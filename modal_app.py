"""
AUGUR Cloud Backend on Modal.com
- Automated 4x/day crons (Europe/Brussels timezone)
- High-priority health anomaly dispatch
- On-demand 'Sync Now' webhook API for the AUGUR iPhone PWA
"""

import modal

# 1. Initialize Modal App
app = modal.App("augur-backend")

# 2. Build Serverless Container Image
image = (
    modal.Image.debian_slim(python_version="3.11")
    .pip_install(
        # Exact pins (same versions as requirements.txt). Upgrade deliberately and test.
        # scipy was dropped: engine/config.py already has an exact math.erf fallback.
        "fastapi>=0.115,<1.0",
        "garminconnect==0.3.2",
        "curl_cffi==0.16.3",
        "supabase==2.31.0",
        "httpx==0.28.1",
        "python-dotenv==1.2.3",
    )
    .add_local_python_source("engine")
)

# 3. Mount Encrypted Secrets from Modal Vault
augur_secret = modal.Secret.from_name("augur-secrets")

# 4. Persistent Volume for Garmin Session Tokens (Prevents Re-Login Security Emails)
token_volume = modal.Volume.from_name("garmin-tokens", create_if_missing=True)
TOKENSTORE_PATH = "/root/.garminconnect"

# Small persistent key-value store (e.g. when the last illness warning was sent, to avoid repeats)
state_store = modal.Dict.from_name("augur-state", create_if_missing=True)
ILLNESS_WARNING_MIN_GAP_DAYS = 3

# Weekly JSON backups of the Supabase tables (download: `modal volume get augur-backups /`)
backup_volume = modal.Volume.from_name("augur-backups", create_if_missing=True)
BACKUP_PATH = "/backups"
BACKUP_KEEP = 12

# =====================================================================
# AUTHENTICATION (Supabase JWT sent by the PWA in the X-Augur-Token header)
# =====================================================================
# A custom header is used (not "Authorization") because browsers do not
# cover "Authorization" with a wildcard Access-Control-Allow-Headers.

try:
    from fastapi import Header, HTTPException
except ImportError:  # fastapi is only needed inside the Modal container
    class HTTPException(Exception):
        def __init__(self, status_code=500, detail=""):
            super().__init__(detail)
            self.status_code = status_code

    def Header(default=None, **_kwargs):
        return default

def _bounded(data, key, default, lo, hi, cast):
    """Reads data[key] as a number within [lo, hi] or raises HTTP 400."""
    raw = data.get(key, default)
    try:
        val = cast(raw)
    except (TypeError, ValueError):
        raise HTTPException(status_code=400, detail=f"Invalid value for {key}")
    if not (lo <= val <= hi):
        raise HTTPException(status_code=400, detail=f"{key} must be between {lo} and {hi}")
    return val


def _valid_date(value):
    from datetime import date, timedelta
    from engine.config import today_local
    try:
        d = date.fromisoformat(str(value))
    except ValueError:
        raise HTTPException(status_code=400, detail="date must be YYYY-MM-DD")
    today = today_local()
    if d > today or d < today - timedelta(days=400):
        raise HTTPException(status_code=400, detail="date out of range")
    return d.isoformat()


def _valid_hhmm(value):
    import re
    s = str(value)
    if not re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d", s):
        raise HTTPException(status_code=400, detail="target_wake_time must be HH:MM")
    return s


def _json_response(payload, accept_encoding=None):
    """
    JSON response, gzip-compressed when the browser accepts it. The telemetry payload is
    ~1.3 MB raw but ~100 KB gzipped, which matters on a phone at 08:00 on mobile data.
    """
    import gzip
    import json
    from fastapi.responses import Response

    body = json.dumps(payload, default=str, separators=(",", ":")).encode("utf-8")
    if accept_encoding and "gzip" in accept_encoding.lower() and len(body) > 1024:
        return Response(
            content=gzip.compress(body, compresslevel=5),
            media_type="application/json",
            headers={"Content-Encoding": "gzip", "Vary": "Accept-Encoding", "Cache-Control": "no-store"},
        )
    return Response(content=body, media_type="application/json", headers={"Cache-Control": "no-store"})


_TOKEN_CACHE: dict = {}
_TOKEN_TTL_SEC = 300


def require_auth(token):
    """
    Verifies a Supabase access token and checks that it belongs to the single
    AUGUR account (APP_USER_EMAIL). Raises HTTPException(401/403) otherwise.
    """
    import os
    import time

    if not token:
        raise HTTPException(status_code=401, detail="Missing authentication token")

    now = time.time()
    if _TOKEN_CACHE.get(token, 0) > now:
        return

    try:
        from supabase import create_client
        client = create_client(os.environ["SUPABASE_URL"], os.environ["SUPABASE_ANON_KEY"])
        res = client.auth.get_user(token)
        user = getattr(res, "user", None)
    except Exception as e:
        print(f"[Auth] Token verification failed: {type(e).__name__}")
        raise HTTPException(status_code=401, detail="Invalid or expired token")

    allowed = (os.environ.get("APP_USER_EMAIL") or "").strip().lower()
    email = ((user.email if user else "") or "").strip().lower()
    if not user or not allowed or email != allowed:
        raise HTTPException(status_code=403, detail="Forbidden")

    # Drop expired entries so the cache cannot grow without bound
    for k in [k for k, exp in _TOKEN_CACHE.items() if exp <= now]:
        _TOKEN_CACHE.pop(k, None)
    _TOKEN_CACHE[token] = now + _TOKEN_TTL_SEC

# =====================================================================
# FAILURE ALERTS
# =====================================================================

def _alert_failure(job, err):
    """Push a high-priority notification so a broken cron is noticed the same day."""
    try:
        from engine import send_phone_notification
        send_phone_notification(
            title=f"AUGUR: {job} failed",
            message=(f"{type(err).__name__}: {str(err)[:180]}. "
                     "Open AUGUR and tap Sync; if it keeps failing, check the Modal logs "
                     "(Garmin login or API change?)."),
            priority="high",
            tags=["warning"],
        )
    except Exception as notify_err:
        print(f"[Alert] Could not send failure notification: {notify_err}")


def _run_with_alert(job, fn, attempts=3, base_delay=3.0):
    """
    Runs fn() with exponential-backoff retries and sends ONE alert only after every
    attempt failed. (Modal-level retries are disabled for these jobs so a bad day
    does not produce a notification per attempt.)
    """
    import time
    last = None
    for i in range(attempts):
        try:
            return fn()
        except Exception as e:
            last = e
            print(f"[{job}] attempt {i + 1}/{attempts} failed: {type(e).__name__}: {e}")
            if i < attempts - 1:
                time.sleep(base_delay * (2 ** i))
    _alert_failure(job, last)
    raise last

# =====================================================================
# CORE ENGINE HELPERS
# =====================================================================

def _sync_and_backfill(garmin, supabase_tuple, lookback_days=7):
    """
    Checks the past `lookback_days` in Supabase daily_summaries.
    If any day is missing or lacks sleep/HR data (e.g. user didn't sync watch for a few days),
    fetches from Garmin and processes each day in strict chronological order (T-n -> T-1 -> T).
    Returns the summary for today.
    """
    from engine import process_day
    from datetime import timedelta
    from engine.config import today_local

    supabase, user_id = supabase_tuple
    today = today_local()
    cutoff = (today - timedelta(days=lookback_days)).isoformat()

    try:
        existing_res = (
            supabase.table("daily_summaries")
            .select("date, sleep_actual_sec, hrv_rmssd, metrics_v2")
            .eq("user_id", user_id)
            .gte("date", cutoff)
            .execute()
        )
        existing_records = {r["date"]: r for r in (existing_res.data or [])}
    except Exception as e:
        print(f"[Backfill Engine] Warning fetching existing summaries: {e}")
        existing_records = {}

    days_to_process = set()
    # Always process today (live data) and yesterday (finalized sleep/strain)
    days_to_process.add(today.isoformat())
    days_to_process.add((today - timedelta(days=1)).isoformat())

    # Check days 2 through lookback_days: if missing or lacking V2 metrics, backfill
    for i in range(2, lookback_days + 1):
        d_str = (today - timedelta(days=i)).isoformat()
        rec = existing_records.get(d_str)
        if not rec or not rec.get("sleep_actual_sec") or not rec.get("hrv_rmssd") or not rec.get("metrics_v2"):
            days_to_process.add(d_str)

    sorted_days = sorted(list(days_to_process))
    print(f"[Backfill Engine] Synchronizing & backfilling {len(sorted_days)} day(s) in chronological order: {sorted_days}...")

    summary_today = None
    for d in sorted_days:
        is_today = (d == today.isoformat())
        try:
            res = process_day(d, garmin=garmin, supabase_tuple=supabase_tuple, quiet=not is_today)
            if is_today:
                summary_today = res
        except Exception as e:
            print(f"[Backfill Engine] Warning processing {d}: {e}")

    token_volume.commit()
    return summary_today

def _default_baselines():
    """Single source of truth for baselines when none are stored (engine dataclass)."""
    from dataclasses import asdict
    from engine import UserBaselines
    d = asdict(UserBaselines(user_id=""))
    d.pop("user_id", None)
    d["baselines_are_defaults"] = True
    return d

def _fetch_telemetry_payload(user_id=None, supabase=None):
    """
    Fetches the latest authenticated daily summary and historical records from Supabase,
    computing 30-day baseline envelopes for vitals, and packing activities, user baselines,
    and habit correlations into a complete telemetry JSON response.
    """
    from engine import get_supabase_client
    if supabase is None or user_id is None:
        supabase, user_id = get_supabase_client()

    res = (
        supabase.table("daily_summaries")
        .select("*")
        .eq("user_id", user_id)
        .order("date", desc=True)
        .limit(90)
        .execute()
    )
    records = res.data or []
    if not records:
        return {}

    latest = dict(records[0])

    # Compute 30-day baseline envelopes (mu +- 1.5 sigma)
    vitals_baseline = {}
    for key, label, unit in [
        ("hrv_rmssd", "HRV (rMSSD)", "ms"),
        ("rhr", "Resting HR", "bpm"),
        ("resp_rate", "Respiration", "brpm"),
        ("spo2", "Pulse Ox (SpO2)", "%")
    ]:
        vals = [r[key] for r in records if r.get(key) is not None]
        if vals:
            mu = sum(vals) / len(vals)
            std = max(0.5, (sum((x - mu) ** 2 for x in vals) / len(vals)) ** 0.5)
            b_min = round(mu - 1.5 * std, 1)
            b_max = round(mu + 1.5 * std, 1)
            cur = vals[0]
            status = "OK" if b_min <= cur <= b_max else "OUTLIER"
            vitals_baseline[key] = {
                "label": label,
                "val": cur,
                "unit": unit,
                "baseline_min": b_min,
                "baseline_max": b_max,
                "status": status
            }

    latest["vitals_baseline"] = vitals_baseline

    # Fetch recent activities for Tab 3 (Activities & Strain) - Limited to 5
    act_res = (
        supabase.table("activities")
        .select("*")
        .eq("user_id", user_id)
        .order("start_time", desc=True)
        .limit(5)
        .execute()
    )
    latest["activities"] = act_res.data or []

    # Fitness / Fatigue / Form from Garmin training load (last 180 days of activities)
    try:
        from datetime import timedelta
        from engine.config import today_local
        from engine.calculators.strain import calculate_training_load_series
        since = (today_local() - timedelta(days=180)).isoformat()
        load_rows = (
            supabase.table("activities").select("date,garmin_load")
            .eq("user_id", user_id).gte("date", since).execute().data or []
        )
        loads = {}
        for r in load_rows:
            if r.get("date") and r.get("garmin_load") is not None:
                loads[r["date"]] = loads.get(r["date"], 0.0) + float(r["garmin_load"])
        latest["training_load"] = calculate_training_load_series(loads, today_local().isoformat())
    except Exception as e:
        print(f"[Telemetry] training load unavailable: {e}")
        latest["training_load"] = {"available": False}

    # Fetch user baselines for Tab 4 (Biological Age)
    try:
        base_res = supabase.table("user_baselines").select("*").eq("user_id", user_id).execute()
        latest["user_baselines"] = base_res.data[0] if base_res.data else _default_baselines()
    except Exception as e:
        print(f"[Telemetry] Could not load user_baselines, using defaults: {e}")
        latest["user_baselines"] = _default_baselines()
        latest["baselines_are_defaults"] = True

    # Fetch habit correlations for Tab 4
    try:
        from engine import calculate_habit_correlations
        latest["habit_correlations"] = calculate_habit_correlations(supabase, user_id)
    except Exception:
        latest["habit_correlations"] = []

    # Promote recommended_bedtime and sleep_equation_str if present in metrics_v2
    if latest.get("metrics_v2") and isinstance(latest["metrics_v2"], dict):
        if not latest.get("recommended_bedtime") and "recommended_bedtime" in latest["metrics_v2"]:
            latest["recommended_bedtime"] = latest["metrics_v2"]["recommended_bedtime"]
        if not latest.get("sleep_equation_str") and "sleep_equation_str" in latest["metrics_v2"]:
            latest["sleep_equation_str"] = latest["metrics_v2"]["sleep_equation_str"]

    # Attach history records (up to 90 days) for Tab 5 Analytics
    latest["history_records"] = records

    return latest

@app.function(
    image=image,
    secrets=[augur_secret],
    volumes={TOKENSTORE_PATH: token_volume},
    schedule=modal.Cron("0 8 * * *", timezone="Europe/Brussels"),
    timeout=420
)
def morning_sync():
    """Notification 2 (08:00): Run pipeline, calculate readiness & dispatch briefing."""
    from engine import notify_morning_readiness, get_garmin_client, get_supabase_client

    def job():
        garmin = get_garmin_client()
        supabase, user_id = get_supabase_client()
        print("[08:00 Cron] Checking backfill window and synchronizing daily data...")
        return _sync_and_backfill(garmin, (supabase, user_id), lookback_days=7)

    summary = _run_with_alert("Morning sync", job)
    if summary:
        print(f"[08:00 Cron] Dispatching Daily Situation Briefing (Recovery: {summary.get('recovery')}%, Strain Target: {summary.get('target_strain_min')}-{summary.get('target_strain_max')})...")
        notify_morning_readiness(summary)
    try:
        _maybe_send_illness_warning()
    except Exception as e:  # never let the warning break the morning job
        print(f"[08:00 Cron] Illness warning check failed: {e}")


def _maybe_send_illness_warning():
    """Elevated resting HR + low HRV two mornings running -> one high-priority push (max every 3 days)."""
    from datetime import date
    from engine import get_supabase_client
    from engine.config import today_local
    from engine.calculators.illness import evaluate_illness_warning
    from engine.services.notifier import notify_illness_warning

    supabase, user_id = get_supabase_client()
    rows = (
        supabase.table("daily_summaries").select("date,rhr,hrv_rmssd,resp_rate")
        .eq("user_id", user_id).order("date", desc=True).limit(70).execute().data or []
    )
    today = today_local()
    info = evaluate_illness_warning(rows, today.isoformat())
    if not info.get("trigger"):
        print(f"[Illness warning] none ({info.get('reason')})")
        return
    last = state_store.get("illness_last_sent", None)
    if last and (today - date.fromisoformat(last)).days < ILLNESS_WARNING_MIN_GAP_DAYS:
        print(f"[Illness warning] pattern present but already warned on {last}")
        return
    notify_illness_warning(info)
    state_store["illness_last_sent"] = today.isoformat()
    print(f"[Illness warning] sent ({info.get('mode')}): {info.get('today')}")

@app.function(image=image, secrets=[augur_secret], schedule=modal.Cron("30 7 * * *", timezone="Europe/Brussels"))
def morning_reminder():
    """Notification 1 (07:30): Prompt user to sync watch over Bluetooth."""
    from engine import notify_morning_sync_reminder
    print("[07:30 Cron] Dispatching Morning Sync Reminder to phone...")
    notify_morning_sync_reminder()

@app.function(image=image, secrets=[augur_secret], schedule=modal.Cron("30 20 * * *", timezone="Europe/Brussels"))
def evening_reminder():
    """Notification 3 (20:30): Prompt user to sync today's strain."""
    from engine import notify_evening_sync_reminder
    print("[20:30 Cron] Dispatching Evening Sync Reminder to phone...")
    notify_evening_sync_reminder()

@app.function(
    image=image,
    secrets=[augur_secret],
    volumes={TOKENSTORE_PATH: token_volume},
    schedule=modal.Cron("0 21 * * *", timezone="Europe/Brussels"),
    timeout=420
)
def evening_sync():
    """Notification 4 (21:00): Calculate bedtime prescription & dispatch wind-down with 2-day backfill."""
    from engine import get_garmin_client, get_supabase_client, process_day, notify_evening_bedtime
    from engine.config import today_local

    def job():
        today_str = today_local().isoformat()
        print(f"[21:00 Cron] Running Bedtime Engine for {today_str} with 2-day backfill...")
        garmin = get_garmin_client()
        supabase_tuple = get_supabase_client()
        summary = _sync_and_backfill(garmin, supabase_tuple, lookback_days=2)
        if not summary:
            summary = process_day(today_str, garmin=garmin, supabase_tuple=supabase_tuple)
        token_volume.commit()
        return summary

    summary = _run_with_alert("Evening sync", job)
    print(f"[21:00 Cron] Dispatching Bedtime Prescription (Target Lights-Out: {summary.get('bedtime')})...")
    notify_evening_bedtime(summary)

# =====================================================================
# SUNDAY WEEKLY REVIEW (rule-based push notification, no AI)
# =====================================================================

@app.function(
    image=image,
    secrets=[augur_secret],
    volumes={BACKUP_PATH: backup_volume},
    schedule=modal.Cron("0 19 * * 0", timezone="Europe/Brussels"),
    timeout=900
)
def weekly_jobs():
    """
    Sundays 19:00 (one scheduled function: Modal's free plan allows 5):
    1) push the weekly review, 2) back up all tables to the augur-backups volume.
    Each part alerts on its own failure and does not stop the other.
    """
    try:
        _weekly_review()
    except Exception as e:
        print(f"[Weekly jobs] review failed: {e}")
    _weekly_backup()


def _weekly_review():
    """Summarise the last 7 days vs the 7 before and push it to the phone."""
    from datetime import timedelta
    from engine import get_supabase_client, send_phone_notification
    from engine.config import today_local
    from engine.services.weekly_review import build_weekly_review

    def job():
        supabase, user_id = get_supabase_client()
        today = today_local()
        rows = (
            supabase.table("daily_summaries").select("*").eq("user_id", user_id)
            .gte("date", (today - timedelta(days=13)).isoformat()).lte("date", today.isoformat())
            .order("date", desc=True).execute().data or []
        )
        week_start = (today - timedelta(days=6)).isoformat()
        this_week = [r for r in rows if r["date"] >= week_start]
        prev_week = [r for r in rows if r["date"] < week_start]
        activities = (
            supabase.table("activities").select("date,duration_sec,workout_strain,activity_type")
            .eq("user_id", user_id).gte("date", week_start).execute().data or []
        )
        review = build_weekly_review(this_week, prev_week, activities)
        if review is None:
            print("[Weekly review] Not enough data this week; skipping.")
            return
        title, message = review
        send_phone_notification(title=title, message=message, priority="normal", tags=["bar_chart"])
        print(f"[Weekly review] Sent: {title}")

    _run_with_alert("Weekly review", job)

# =====================================================================
# WEEKLY BACKUP
# =====================================================================

def _weekly_backup():
    """Dump every table to a dated JSON file on the augur-backups volume (runs inside weekly_jobs)."""
    import json
    import os
    from engine import get_supabase_client
    from engine.config import today_local

    def job():
        supabase, user_id = get_supabase_client()
        tables = {"daily_summaries": "date", "activities": "id", "habit_logs": "date", "user_baselines": None}
        dump = {}
        for table, order_col in tables.items():
            rows, start, page = [], 0, 1000
            while True:
                q = supabase.table(table).select("*").eq("user_id", user_id)
                if order_col:
                    q = q.order(order_col)
                batch = q.range(start, start + page - 1).execute().data or []
                rows.extend(batch)
                if len(batch) < page:
                    break
                start += page
            dump[table] = rows
            print(f"[Backup] {table}: {len(rows)} rows")

        os.makedirs(BACKUP_PATH, exist_ok=True)
        path = f"{BACKUP_PATH}/augur-backup-{today_local().isoformat()}.json"
        with open(path, "w") as f:
            json.dump(dump, f, default=str)

        files = sorted(x for x in os.listdir(BACKUP_PATH) if x.startswith("augur-backup-"))
        for old in files[:-BACKUP_KEEP]:
            os.remove(os.path.join(BACKUP_PATH, old))
        backup_volume.commit()
        print(f"[Backup] Wrote {path} (keeping last {BACKUP_KEEP})")

    _run_with_alert("Weekly backup", job)

# =====================================================================
# ON-DEMAND WEBHOOK API FOR THE "SYNC NOW" BUTTON IN AUGUR PWA
# =====================================================================

@app.function(
    image=image, 
    secrets=[augur_secret], 
    volumes={TOKENSTORE_PATH: token_volume},
    retries=modal.Retries(max_retries=3, backoff_coefficient=2.0, initial_delay=2.0),
    timeout=180
)
def run_pipeline_sync(lookback_days: int = 2):
    """Internal runner that syncs Garmin and Supabase and returns the telemetry payload."""
    from engine import get_garmin_client, get_supabase_client

    garmin = get_garmin_client()
    supabase, user_id = get_supabase_client()
    supabase_tuple = (supabase, user_id)

    _sync_and_backfill(garmin, supabase_tuple, lookback_days=lookback_days)
    token_volume.commit()
    return _fetch_telemetry_payload(user_id=user_id, supabase=supabase)

@app.function(
    image=image, 
    secrets=[augur_secret], 
    volumes={TOKENSTORE_PATH: token_volume},
    timeout=180
)
@modal.fastapi_endpoint(method="POST")
def sync_now(x_augur_token: str = Header(None), accept_encoding: str = Header(None)):
    """
    Public HTTPS Webhook endpoint triggered when tapping 'Sync Now' in AUGUR on iPhone.
    Fetches fresh Garmin endpoints, updates Supabase, and returns latest telemetry JSON.
    Reuses persistent OAuth tokens stored in garmin-tokens volume to avoid sign-in emails.
    Automatically checks the past 7 days and backfills any days missed if the watch was not synced.
    """
    require_auth(x_augur_token)
    from engine import get_garmin_client, get_supabase_client

    garmin = get_garmin_client()
    supabase, user_id = get_supabase_client()
    supabase_tuple = (supabase, user_id)

    _sync_and_backfill(garmin, supabase_tuple, lookback_days=14)
    token_volume.commit()
    return _json_response(_fetch_telemetry_payload(user_id=user_id, supabase=supabase), accept_encoding)

@app.function(
    image=image, 
    secrets=[augur_secret], 
    volumes={TOKENSTORE_PATH: token_volume},
    timeout=600
)
@modal.fastapi_endpoint(method="POST")
def backfill_now(days: int = 14, x_augur_token: str = Header(None)):
    """
    Explicitly forces a full backfill of the past N days from Garmin Connect,
    re-computing all 20 Version 2 metrics and overwriting existing rows in Supabase.
    """
    require_auth(x_augur_token)
    from engine import get_garmin_client, get_supabase_client, process_day
    from datetime import timedelta
    from engine.config import today_local
    garmin = get_garmin_client()
    supabase, user_id = get_supabase_client()
    supabase_tuple = (supabase, user_id)
    today = today_local()
    results = []
    for i in range(days, -1, -1):
        d_str = (today - timedelta(days=i)).isoformat()
        try:
            print(f"[Forced Backfill] Repopulating {d_str}...")
            res = process_day(d_str, garmin=garmin, supabase_tuple=supabase_tuple, quiet=True)
            results.append({"date": d_str, "status": "ok"})
        except Exception as e:
            print(f"[Forced Backfill] Error {d_str}: {e}")
            results.append({"date": d_str, "status": "error", "error": str(e)})
    token_volume.commit()
    return {"repopulated_days": results, "latest": _fetch_telemetry_payload(user_id=user_id, supabase=supabase)}

@app.function(
    image=image,
    secrets=[augur_secret],
    volumes={TOKENSTORE_PATH: token_volume},
    timeout=7200
)
def run_backfill_range(days: int = 90):
    """One-off long backfill (run with `modal run modal_app.py --action backfill --days 90`)."""
    from datetime import timedelta
    from engine import get_garmin_client, get_supabase_client, process_day
    from engine.config import today_local

    garmin = get_garmin_client()
    supabase_tuple = get_supabase_client()
    today = today_local()
    ok, errors = 0, []
    for i in range(days, -1, -1):
        d_str = (today - timedelta(days=i)).isoformat()
        try:
            process_day(d_str, garmin=garmin, supabase_tuple=supabase_tuple, quiet=True)
            ok += 1
            print(f"[Backfill] {d_str} ok ({ok} done)")
        except Exception as e:
            errors.append(f"{d_str}: {e}")
            print(f"[Backfill] {d_str} FAILED: {e}")
        if i % 10 == 0:
            token_volume.commit()
    token_volume.commit()
    return {"ok": ok, "error_count": len(errors), "errors": errors[:20]}

@app.function(image=image, secrets=[augur_secret], timeout=30)
@modal.fastapi_endpoint(method="GET")
def get_telemetry(x_augur_token: str = Header(None), accept_encoding: str = Header(None)):
    """
    Public fast-read HTTPS endpoint for the AUGUR PWA frontend.
    Fetches the latest authenticated daily summary from Supabase and returns JSON,
    including rolling 30-day baseline envelopes for HRV, RHR, Respiration, and SpO2.
    """
    require_auth(x_augur_token)
    return _json_response(_fetch_telemetry_payload(), accept_encoding)

@app.function(image=image, secrets=[augur_secret], timeout=30)
@modal.fastapi_endpoint(method="POST")
def log_habits(data: dict, x_augur_token: str = Header(None)):
    """Logs yesterday's habits into Supabase habit_logs table"""
    require_auth(x_augur_token)
    from engine import get_supabase_client
    supabase, user_id = get_supabase_client()
    row = {
        "user_id": user_id,
        "date": _valid_date(data.get("date")),
        "alcohol": bool(data.get("alcohol", False)),
        "party": bool(data.get("party", False)),
        "late_meal": bool(data.get("late_meal", False)),
        "late_caffeine": bool(data.get("late_caffeine", False)),
        "any_caffeine": bool(data.get("any_caffeine", False)),
        "screen_in_bed": bool(data.get("screen_in_bed", False)),
        "travel_day": bool(data.get("travel_day", False)),
    }
    try:
        res = supabase.table("habit_logs").upsert(row, on_conflict="user_id,date").execute()
        return {"status": "success", "data": res.data}
    except Exception as e:
        # Graceful fallback if party column is not yet migrated in Supabase
        if "party" in str(e).lower():
            print("[habit_logs] WARNING: 'party' column missing - run supabase_migration_v3.sql")
            row.pop("party", None)
            res = supabase.table("habit_logs").upsert(row, on_conflict="user_id,date").execute()
            return {"status": "success", "data": res.data, "note": "party column pending"}
        raise e

@app.function(image=image, secrets=[augur_secret], timeout=30)
@modal.fastapi_endpoint(method="POST")
def send_test_notification(x_augur_token: str = Header(None)):
    """Triggers an immediate test push notification with today's live telemetry to the user's phone via OneSignal."""
    require_auth(x_augur_token)
    import os
    from engine import get_supabase_client, send_phone_notification

    supabase, user_id = get_supabase_client()
    res = (
        supabase.table("daily_summaries")
        .select("*")
        .eq("user_id", user_id)
        .order("date", desc=True)
        .limit(1)
        .execute()
    )

    if res.data:
        today = res.data[0]
        rec = round(today.get("recovery_score") or 0)
        driver = today.get("recovery_driver") or "Autonomic tone optimal"
        hrv = round(today.get("hrv_rmssd") or 0)
        rhr = round(today.get("rhr") or 0)
        strain = round(float(today.get("day_strain") or 0), 1)
        t_min = round(float(today.get("target_strain_min") or 12.0), 1)
        t_max = round(float(today.get("target_strain_max") or 14.5), 1)
        date_str = today.get("date") or "Today"
        title = f"AUGUR • {date_str} Live Telemetry"
        message = f"Recovery: {rec}% ({driver}) | HRV: {hrv}ms • RHR: {rhr}bpm | Strain: {strain} (Target {t_min}–{t_max})"
    else:
        title = "AUGUR • System Notification"
        message = "AUGUR system connected and operational. Awaiting first telemetry sync."

    delivered, details = send_phone_notification(
        title=title,
        message=message,
        priority="high",
        tags=["zap", "muscle"],
        return_details=True
    )

    return {
        "status": "success" if delivered else "warning",
        "delivered": delivered,
        "recipients": details.get("recipients", 0),
        "onesignal_id": details.get("id"),
        "title": title,
        "message": message,
        "errors": details.get("errors"),
    }

@app.function(image=image, secrets=[augur_secret], timeout=30)
@modal.fastapi_endpoint(method="POST")
def save_settings(data: dict, x_augur_token: str = Header(None)):
    """Saves user physiological baselines (Max HR, Sleep Need, Wake Time, Debt Payback, etc.) into Supabase user_baselines table"""
    require_auth(x_augur_token)
    from engine import get_supabase_client
    supabase, user_id = get_supabase_client()
    row = {
        "user_id": user_id,
        "max_hr": _bounded(data, "max_hr", 202, 120, 230, int),
        "baseline_sleep_need_min": _bounded(data, "sleep_need_min", 435, 240, 720, int),
        "target_wake_time": _valid_hhmm(data.get("target_wake_time", "07:00")),
        "debt_payback_rate": _bounded(data, "debt_payback_rate", 0.33, 0.0, 1.0, float),
        "vo2_max": _bounded(data, "vo2_max", 51.5, 10, 95, float),
        "birth_year": _bounded(data, "birth_year", 2004, 1920, 2020, int),
    }
    try:
        res = supabase.table("user_baselines").upsert(row, on_conflict="user_id").execute()
        return {"status": "success", "data": res.data}
    except Exception as e:
        # Graceful fallback if target_wake_time or debt_payback_rate columns have not yet been added in Supabase
        print(f"[user_baselines] WARNING: full upsert failed ({e}) - run supabase_migration_v3.sql")
        if "target_wake_time" in str(e).lower():
            row.pop("target_wake_time", None)
        if "debt_payback_rate" in str(e).lower():
            row.pop("debt_payback_rate", None)
        try:
            res = supabase.table("user_baselines").upsert(row, on_conflict="user_id").execute()
            return {"status": "success", "data": res.data, "note": "fallback schema applied"}
        except Exception as inner_e:
            raise inner_e

# =====================================================================
# LOCAL ENTRYPOINT FOR TESTING ON MODAL WITHOUT DEPLOYING
# =====================================================================

@app.local_entrypoint()
def main(action: str = "sync", days: int = 90):
    """
    Test the new engine on Modal serverless cloud using local branch code without deploying to production.
    Usage:
        modal run modal_app.py
        modal run modal_app.py --action morning
        modal run modal_app.py --action evening
    """
    print(f"🚀 Running ephemeral test on Modal cloud (action='{action}')...")
    if action == "morning":
        morning_sync.remote()
        print("✓ Morning sync completed successfully on Modal!")
    elif action == "evening":
        evening_sync.remote()
        print("✓ Evening sync completed successfully on Modal!")
    elif action == "backfill":
        result = run_backfill_range.remote(days=days)
        print(f"✓ Backfill finished: {result['ok']} days ok, {result['error_count']} failed")
        for line in result["errors"]:
            print("  ", line)
    else:
        res = run_pipeline_sync.remote(lookback_days=2)
        print("✓ Sync executed successfully on Modal cloud!")
        print(f"  Record Date : {res.get('date')}")
        print(f"  Recovery    : {res.get('recovery_score')}% ({res.get('recovery_driver')})")
        print(f"  Day Strain  : {res.get('day_strain')}")
        print(f"  HRV RMSSD   : {res.get('hrv_rmssd')} ms")
        print(f"  Bedtime     : {res.get('bedtime')}")

