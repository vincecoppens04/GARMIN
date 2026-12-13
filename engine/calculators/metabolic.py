from datetime import datetime
from typing import Optional, Any

def interpolate_hr(points: list, t_ms: float) -> Optional[float]:
    """Linear interpolation of heart rate at t_ms from sorted (timestamp, bpm) points.
    Returns None unless a reading exists at or before AND at or after t_ms, within 3 minutes."""
    before = after = None
    for ts, bpm in points:
        if ts <= t_ms:
            before = (ts, bpm)
        elif after is None:
            after = (ts, bpm)
            break
    if before is None or after is None:
        return None
    if t_ms - before[0] > 180000 or after[0] - t_ms > 180000:
        return None
    span = after[0] - before[0]
    if span <= 0:
        return float(before[1])
    return before[1] + (after[1] - before[1]) * (t_ms - before[0]) / span


def calculate_activity_metabolic_and_recovery(
    act: dict[str, Any],
    max_hr: int = 202,
    rhr: int = 45,
    stress_raw: Optional[dict[str, Any]] = None,
    hr_raw: Optional[dict[str, Any]] = None
) -> dict[str, Any]:
    """
    Heart Rate Recovery (HRR), Glycogen Depletion & Stress Recovery Index.
    Extracts or derives HR drop (HRR 60s & 120s), calculates carb refuel target,
    and measures autonomic recovery duration.
    """
    calories = float(act.get("calories") or 0)
    dur_total = float(act.get("duration") or act.get("duration_sec") or 0)

    # Glycogen Depletion
    z3 = float(act.get("hrTimeInZone_3") or 0)
    z4 = float(act.get("hrTimeInZone_4") or 0)
    z5 = float(act.get("hrTimeInZone_5") or 0)
    f_glycolytic = (z3 + z4 + z5) / max(1.0, dur_total) if dur_total > 0 else 0.40

    glycogen_kcal = int(round(calories * (0.35 + 0.60 * f_glycolytic)))
    carb_refuel_g = int(round(glycogen_kcal / 4.0))

    # HR Recovery (HRR)
    avg_hr = float(act.get("averageHR") or act.get("avg_hr") or 140)
    peak_hr = float(act.get("maxHR") or act.get("max_hr") or 165)
    
    hrr_60s = act.get("heartRateRecovery") or act.get("hrr_60s")
    hrr_120s = act.get("hrr_120s")

    # Garmin's daily heart-rate stream has one reading about every 2 minutes, so exact 60 s / 120 s
    # values do not exist. Estimate them by linear interpolation between neighbouring readings,
    # and only when readings exist on both sides of each target time.
    hrr_estimated = False
    if hrr_60s is None and hr_raw and isinstance(hr_raw, dict):
        pts = sorted(
            [(p[0], p[1]) for p in (hr_raw.get("heartRateValues") or []) if isinstance(p, (list, tuple)) and len(p) >= 2 and p[0] is not None and p[1] is not None]
        )
        t_start = act.get("beginTimestamp")
        if not t_start and act.get("startTimeGMT"):
            try:
                t_start = datetime.fromisoformat(act["startTimeGMT"].replace("Z", "+00:00")).timestamp() * 1000
            except Exception:
                pass
        dur_s = float(act.get("elapsedDuration") or act.get("duration") or 0)
        if t_start is not None and dur_s and len(pts) >= 4:
            t_end = t_start + dur_s * 1000
            # End-of-effort HR: mean of the last two readings in the final 4 minutes of the activity
            last = [p[1] for p in pts if (t_end - 240000) <= p[0] <= t_end][-2:]
            end_hr = sum(last) / len(last) if last else None
            h60 = interpolate_hr(pts, t_end + 60000)
            h120 = interpolate_hr(pts, t_end + 120000)
            if end_hr is not None and h60 is not None:
                hrr_60s = max(0, int(round(end_hr - h60)))
                hrr_estimated = True
            if end_hr is not None and h120 is not None:
                hrr_120s = max(0, int(round(end_hr - h120)))
                hrr_estimated = True

    if hrr_120s is not None or hrr_60s is not None:
        score = hrr_120s if hrr_120s is not None else (hrr_60s * 1.6)
        # Thresholds are rough guides; a single reading is a hint, not a diagnosis.
        if score >= 30:
            hrr_bench = "Strong (large drop after stopping)"
        elif score >= 18:
            hrr_bench = "Typical recovery"
        else:
            hrr_bench = "Slow (can reflect fatigue, heat, dehydration or a cooldown that was too short)"
        if hrr_estimated:
            hrr_bench += " - estimated from 2-minute readings"
    else:
        hrr_bench = None

    # Stress Resistance Index (post-workout recovery duration in minutes)
    stress_recovery_min = None
    if stress_raw and isinstance(stress_raw, dict):
        stress_pts = stress_raw.get("stressValuesArray") or []
        start_gmt = act.get("startTimeGMT")
        if start_gmt and stress_pts:
            try:
                t_end = datetime.fromisoformat(start_gmt.replace("Z", "+00:00")).timestamp() * 1000 + (dur_total * 1000)
                post_pts = [p for p in stress_pts if len(p) >= 2 and p[0] >= t_end and p[1] > 0]
                for i in range(len(post_pts) - 1):
                    if post_pts[i][1] < 25 and post_pts[i+1][1] < 25:
                        stress_recovery_min = max(5, int((post_pts[i][0] - t_end) / 60000))
                        break
            except Exception:
                pass

    zones_sec = [float(act.get(f"hrTimeInZone_{i}") or 0) for i in range(1, 6)]

    return {
        "hr_zone_sec": zones_sec,
        "glycogen_depleted_kcal": glycogen_kcal,
        "carb_refuel_target_g": carb_refuel_g,
        "f_glycolytic": round(f_glycolytic, 2),
        "hrr_60s": hrr_60s,
        "hrr_120s": hrr_120s,
        "hrr_benchmark": hrr_bench,
        "stress_recovery_min": stress_recovery_min
    }

def calculate_alcohol_latency(
    sleep_raw: dict[str, Any],
    habit_entry: Optional[dict[str, Any]],
    baseline_rhr: float,
    clean_baseline_hr: Optional[float] = None,
) -> dict[str, Any]:
    """
    Alcohol Clearance & Sympathetic Delay Latency.
    Hours after falling asleep until heart rate first holds within baseline RHR + 2 bpm.
    The latency is measured every night; the "clean" reference is the median of your own
    alcohol-free nights (clean_baseline_hr), falling back to a typical 1.2 h until enough exist.
    """
    had_alcohol = bool(habit_entry and habit_entry.get("alcohol"))
    sleep_hr_list = sleep_raw.get("sleepHeartRate") or [] if isinstance(sleep_raw, dict) else []
    valid_items = [p for p in sleep_hr_list if isinstance(p, dict) and p.get("value") is not None and p.get("startGMT") is not None]
    clean_ref = float(clean_baseline_hr) if clean_baseline_hr else 1.2
    ref_note = "your own clean-night median" if clean_baseline_hr else "a typical 1.2 h (not enough clean nights yet)"

    measured = None
    if valid_items:
        target_thresh = baseline_rhr + 2.0
        start_epoch = valid_items[0]["startGMT"]
        streak = 0
        for item in valid_items:
            if item["value"] <= target_thresh:
                streak += 1
                if streak >= 6:
                    measured = round((item["startGMT"] - start_epoch) / 3600000.0, 1)
                    break
            else:
                streak = 0

    if not had_alcohol:
        return {
            "had_alcohol": False,
            "latency_hr": measured,
            "delta_latency_hr": 0.0,
            "status": "CLEAN",
            "desc": "No alcohol logged. This night's measured latency is used to build your personal clean-night baseline."
        }

    if not valid_items:
        return {
            "had_alcohol": True,
            "latency_hr": None,
            "delta_latency_hr": None,
            "status": "AWAITING_TELEMETRY",
            "desc": "Alcohol logged. Waiting for overnight heart-rate data to measure the effect."
        }

    latency_hr = measured if measured is not None else 5.5
    delta_latency = round(max(0.0, latency_hr - clean_ref), 1)
    return {
        "had_alcohol": True,
        "latency_hr": latency_hr,
        "delta_latency_hr": delta_latency,
        "status": "SYMPATHETIC_DELAY" if delta_latency > 1.0 else "CLEAN",
        "desc": f"Heart rate took {delta_latency} h longer than {ref_note} ({clean_ref} h) to settle after falling asleep."
    }


def calculate_caffeine_clearance(
    habit_entry: Optional[dict[str, Any]],
    bedtime_str: str = "23:00"
) -> dict[str, Any]:
    """
    Caffeine Half-Life Depletion Curve.
    Uses 5-hour physiological half-life to track adenosine receptor clearance before lights out.
    """
    had_late = bool(habit_entry and habit_entry.get("late_caffeine"))
    had_any = bool(habit_entry and habit_entry.get("any_caffeine"))

    if not had_any and not had_late:
        return {
            "active": False,
            "initial_dose_mg": 0,
            "intake_time": "None",
            "bedtime_time": bedtime_str,
            "remaining_mg_at_bedtime": 0.0,
            "exceeds_threshold": False,
            "curve_points": [{"t": f"{h:02d}:00", "mg": 0.0} for h in range(12)],
            "status": "CLEAR",
            "desc": "No caffeine logged today. Adenosine receptors unblocked, optimizing deep slow-wave stage 3/4 sleep."
        }

    c0 = 180 if (had_late and had_any) else (150 if had_late else 100)
    intake_hour = 15.5 if had_late else 11.0

    try:
        bh, bm = [int(x) for x in bedtime_str.split(":")]
        bedtime_hour = bh + (bm / 60.0)
    except Exception:
        bedtime_hour = 23.0

    delta_t = max(0.0, bedtime_hour - intake_hour)
    remaining_mg = round(c0 * ((0.5) ** (delta_t / 5.0)), 1)

    curve_points = []
    for h in range(13):
        t_h = intake_hour + h
        mg = round(c0 * ((0.5) ** (h / 5.0)), 1)
        h_mod = int(t_h % 24)
        curve_points.append({"t": f"{h_mod:02d}:00", "mg": mg})

    return {
        "active": True,
        "initial_dose_mg": c0,
        "intake_time": f"{int(intake_hour):02d}:{int((intake_hour%1)*60):02d}",
        "bedtime_time": bedtime_str,
        "remaining_mg_at_bedtime": remaining_mg,
        "exceeds_threshold": remaining_mg > 25.0,
        "curve_points": curve_points,
        "status": "EXCEEDS_THRESHOLD" if remaining_mg > 25.0 else "CLEAR",
        "desc": f"Estimate: residual caffeine ({remaining_mg}mg at lights-out) {'exceeds' if remaining_mg > 25.0 else 'clears'} a 25mg working threshold. Assumes about 100 mg per coffee, a 5 h half-life and intake at 11:00 (15:30 if late)."
    }
