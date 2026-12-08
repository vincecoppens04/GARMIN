"""
Illness / overreaching early warning.

Fires when, on BOTH this morning and yesterday morning, resting HR is clearly above your normal
and overnight HRV is clearly below it. Elevated RHR + suppressed HRV together, two days running,
is one of the more reliable early signs of getting sick (wearable studies found it often shows
1-2 days before symptoms). A single very strong morning (both 2 SD out, with raised breathing
rate) also fires. "Normal" = your own 60 days before yesterday.
"""
import math
from typing import Any, Optional

MIN_BASELINE_DAYS = 21


def _stats(values: list[float]) -> tuple[float, float]:
    mu = sum(values) / len(values)
    sd = math.sqrt(sum((v - mu) ** 2 for v in values) / len(values))
    return mu, sd


def _day_signal(row: dict[str, Any], base: dict[str, tuple[float, float]], strength: float) -> Optional[dict[str, Any]]:
    """Returns the deviations when RHR is up AND HRV is down by `strength` SDs, else None."""
    rhr, hrv = row.get("rhr"), row.get("hrv_rmssd")
    if rhr is None or not hrv or hrv <= 0:
        return None
    mu_r, sd_r = base["rhr"]
    mu_h, sd_h = base["ln_hrv"]
    rhr_up = float(rhr) >= mu_r + max(strength * sd_r, 2.0 * strength)   # at least 2 bpm per SD step
    hrv_low = math.log(float(hrv)) <= mu_h - strength * max(sd_h, 0.04)
    if not (rhr_up and hrv_low):
        return None
    out = {
        "date": row.get("date"),
        "rhr_delta": round(float(rhr) - mu_r, 1),
        "hrv_pct": round((float(hrv) / math.exp(mu_h) - 1) * 100),
        "resp_up": False,
    }
    if "resp" in base and row.get("resp_rate") is not None:
        mu_p, sd_p = base["resp"]
        out["resp_up"] = float(row["resp_rate"]) >= mu_p + max(sd_p, 0.8)
    return out


def evaluate_illness_warning(rows_newest_first: list[dict[str, Any]], today_str: str) -> dict[str, Any]:
    rows = [r for r in rows_newest_first if r.get("date")]
    if len(rows) < 2 or rows[0]["date"] != today_str:
        return {"trigger": False, "reason": "today's data not synced yet"}

    baseline_rows = rows[2:62]
    rhr_vals = [float(r["rhr"]) for r in baseline_rows if r.get("rhr") is not None]
    hrv_vals = [math.log(float(r["hrv_rmssd"])) for r in baseline_rows if r.get("hrv_rmssd")]
    if len(rhr_vals) < MIN_BASELINE_DAYS or len(hrv_vals) < MIN_BASELINE_DAYS:
        return {"trigger": False, "reason": "baseline still building"}
    base = {"rhr": _stats(rhr_vals), "ln_hrv": _stats(hrv_vals)}
    resp_vals = [float(r["resp_rate"]) for r in baseline_rows if r.get("resp_rate") is not None]
    if len(resp_vals) >= MIN_BASELINE_DAYS:
        base["resp"] = _stats(resp_vals)

    today, yesterday = rows[0], rows[1]
    t1 = _day_signal(today, base, 1.0)
    y1 = _day_signal(yesterday, base, 1.0)
    if t1 and y1:
        return {"trigger": True, "mode": "two_days", "today": t1, "yesterday": y1}
    t2 = _day_signal(today, base, 2.0)
    if t2 and t2["resp_up"]:
        return {"trigger": True, "mode": "strong_day", "today": t2}
    return {"trigger": False, "reason": "no warning pattern", "today_signal": bool(t1)}
