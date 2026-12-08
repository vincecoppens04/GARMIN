"""Sunday weekly review: a short, rule-based summary of the past 7 days (no AI, no cost)."""
from datetime import date
from typing import Any, Optional

HARD_DAY_STRAIN = 12.0
WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]


def _avg(values: list[float]) -> Optional[float]:
    return sum(values) / len(values) if values else None


def _vals(rows: list[dict[str, Any]], key: str) -> list[float]:
    return [float(r[key]) for r in rows if r.get(key) is not None]


def _arrow(delta: Optional[float], threshold: float) -> str:
    if delta is None or abs(delta) < threshold:
        return ""
    return " ▲" if delta > 0 else " ▼"


def build_weekly_review(
    this_week: list[dict[str, Any]],
    prev_week: list[dict[str, Any]],
    activities: list[dict[str, Any]],
) -> Optional[tuple[str, str]]:
    """Returns (title, message) or None when there is too little data to say anything useful."""
    rec = _vals(this_week, "recovery_score")
    if len(rec) < 3:
        return None

    rec_avg = _avg(rec)
    rec_prev = _avg(_vals(prev_week, "recovery_score"))
    hrv_avg = _avg(_vals(this_week, "hrv_rmssd"))
    hrv_prev = _avg(_vals(prev_week, "hrv_rmssd"))
    sleep_h = _avg([s / 3600.0 for s in _vals(this_week, "sleep_actual_sec")])
    need_h = _avg([m / 60.0 for m in _vals(this_week, "sleep_need_min")]) or 7.25
    hard_days = sum(1 for r in this_week if (r.get("day_strain") or 0) >= HARD_DAY_STRAIN)
    sessions = len(activities)
    minutes = int(round(sum(float(a.get("duration_sec") or 0) for a in activities) / 60.0))

    dated = [r for r in this_week if r.get("recovery_score") is not None and r.get("date")]
    best = max(dated, key=lambda r: r["recovery_score"]) if dated else None
    worst = min(dated, key=lambda r: r["recovery_score"]) if dated else None
    day_name = lambda r: WEEKDAYS[date.fromisoformat(r["date"]).weekday()]

    latest = max(this_week, key=lambda r: r.get("date") or "")
    acwr = ((latest.get("metrics_v2") or {}).get("acwr_info") or {})
    zone = acwr.get("zone_key")
    flagged = any(r.get("health_status") in ("WATCH", "HIGH_STRAIN_SICKNESS") for r in this_week) or any(
        (r.get("health_alerts") or []) for r in this_week)

    # One suggestion, most important first
    if flagged:
        tip = "Your vitals were flagged this week: ease into Monday and check how you feel before a hard session."
    elif zone in ("DANGER", "OVERLOAD"):
        tip = "Load is climbing faster than your base: plan a lighter week or one extra rest day."
    elif sleep_h is not None and sleep_h < need_h - 0.75:
        tip = f"Sleep is the lever: you averaged {sleep_h:.1f} h against a need of about {need_h:.1f} h."
    elif rec_prev is not None and rec_avg - rec_prev <= -8 and hard_days >= 3:
        tip = "Recovery dropped while hard days piled up: consider a lighter few days."
    elif hard_days == 0 and zone == "UNDER":
        tip = "Light week and load is below your base: there is room for a hard session."
    else:
        tip = "Solid week. Keep the rhythm."

    lines = [
        f"Recovery {rec_avg:.0f}%" + _arrow(None if rec_prev is None else rec_avg - rec_prev, 3)
        + (f" | HRV {hrv_avg:.0f} ms" + _arrow(None if hrv_prev is None or hrv_avg is None else hrv_avg - hrv_prev, 3)
           if hrv_avg is not None else ""),
        (f"Sleep {sleep_h:.1f} h avg" if sleep_h is not None else "Sleep n/a")
        + f" | {hard_days} hard day{'s' if hard_days != 1 else ''}"
        + (f" | {sessions} workout{'s' if sessions != 1 else ''} ({minutes} min)" if sessions else ""),
    ]
    if best and worst and best["date"] != worst["date"]:
        lines.append(f"Best {day_name(best)} ({best['recovery_score']:.0f}%), lowest {day_name(worst)} ({worst['recovery_score']:.0f}%)")
    lines.append(tip)

    title = f"Week in review: recovery {rec_avg:.0f}%" + _arrow(None if rec_prev is None else rec_avg - rec_prev, 3)
    return title, "\n".join(lines)
