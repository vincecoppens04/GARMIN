"""Regression tests for the calculation review fixes."""
from engine.calculators.autonomic import calculate_autonomic_sleep_profile
from engine.calculators.recovery import calculate_daytime_stress_balance
from engine.calculators.sleep import calculate_sleep_ledger_and_bedtime, calculate_social_jetlag
from engine.calculators.strain import calculate_load_polarization
from engine.calculators.habits import calculate_weather_sleep_correlation


def _sleep_hr(values):
    return {"sleepHeartRate": [{"value": v, "startGMT": 1_000_000 + i * 120_000} for i, v in enumerate(values)]}


def test_dip_compares_mean_sleep_hr_to_mean_waking_hr():
    # Sleeping ~50 bpm (min 44) vs awake 76 bpm, resting HR 46: a real ~34% dip.
    profile = calculate_autonomic_sleep_profile(_sleep_hr([50] * 30 + [44] + [50] * 30), 46, 76.0)
    assert 30 < profile["dip_pct"] < 38
    assert profile["dipping_tier"] == "Deep Dipper"


def test_old_method_would_have_flagged_non_dipper():
    # The former formula (lowest HR vs resting HR) gives only ~4%: documents why it was replaced.
    assert round((46 - 44) / 46 * 100, 1) < 10


def test_dip_needs_waking_data():
    profile = calculate_autonomic_sleep_profile(_sleep_hr([50] * 20), 46, None)
    assert profile["dip_pct"] is None and profile["dipping_tier"] == "NO DATA"


def test_stress_balance_ignores_sleep_window():
    # 3-minute samples: 60 asleep (stress 10) then 20 awake rest, 20 awake high stress.
    asleep = [[i * 180_000, 10] for i in range(60)]
    awake = [[(60 + i) * 180_000, 15] for i in range(20)] + [[(80 + i) * 180_000, 60] for i in range(20)]
    raw = {"stressValuesArray": asleep + awake}
    with_sleep = calculate_daytime_stress_balance(raw)
    waking_only = calculate_daytime_stress_balance(raw, 0, 59 * 180_000)
    assert with_sleep["stress_balance_ratio"] == 4.0     # inflated by sleep
    assert waking_only["stress_balance_ratio"] == 1.0    # 20 rest vs 20 high


def test_sleep_ledger_survives_null_debt_from_database():
    debt, target, bedtime, _ = calculate_sleep_ledger_and_bedtime(
        435, 0.33, {"sleep_debt_min": None, "sleep_actual_sec": 400 * 60}, 12.0, "2026-11-20")
    assert isinstance(debt, int) and ":" in bedtime


def test_social_jetlag_does_not_invent_a_value():
    weekday = [{"date": "2026-11-18", "sleep_onset": "2026-11-17T23:30:00+01:00",
                "sleep_wake": "2026-11-18T07:00:00+01:00"}]
    res = calculate_social_jetlag(weekday)
    assert res["social_jetlag_min"] is None and res["status"] == "NO_DATA"


def test_polarization_reads_zones_from_stored_metrics():
    acts = [{"metrics_v2": {"hr_zone_sec": [2400, 1200, 300, 120, 60]}}]
    res = calculate_load_polarization(acts, 202, 46)
    assert res["total_min"] == 68.0 and res["pct_low"] > 75


def test_weather_correlation_is_not_fabricated():
    res = calculate_weather_sleep_correlation([])
    assert res["available"] is False and "temp_pearson_r" not in res


# ---- second review round -------------------------------------------------------

from engine.calculators.metabolic import calculate_activity_metabolic_and_recovery, calculate_alcohol_latency, interpolate_hr
from engine.calculators.strain import calculate_sport_strain_penalties, calculate_strain_and_curve, calculate_target_strain_window
from engine.calculators.recovery import calculate_recovery_and_health_stress


def test_everyday_heart_rate_no_longer_counts_as_strain():
    # 12 hours at 70 bpm (resting 47, max 202) is quiet daily living, not training.
    pts = [[i * 120_000, 70] for i in range(360)]
    strain, _ = calculate_strain_and_curve({"heartRateValues": pts}, 47, 202, "1970-01-01")
    assert strain == 0.0


def test_hard_effort_still_registers():
    pts = [[i * 120_000, 150] for i in range(60)]  # 2 h at 150 bpm
    strain, _ = calculate_strain_and_curve({"heartRateValues": pts}, 47, 202, "1970-01-01")
    assert strain > 9


def test_target_strain_is_linear_in_recovery():
    assert calculate_target_strain_window(60, "NORMAL") == (10.5, 13.5)
    low, high = calculate_target_strain_window(95, "NORMAL")
    assert high <= 21 and low > 15


def test_average_day_is_no_longer_green():
    hist = [{"hrv_rmssd": 80.0 + (i % 3), "rhr": 46.0 + (i % 2)} for i in range(20)]
    score, *_ = calculate_recovery_and_health_stress(81.0, 46, None, None, 27000, 435, hist)
    assert 50 <= score <= 66


def test_interpolated_hr_needs_readings_on_both_sides():
    pts = [(0, 150), (120_000, 110), (240_000, 100)]
    assert interpolate_hr(pts, 60_000) == 130
    assert interpolate_hr(pts, 300_000) is None
    assert interpolate_hr(pts, -1) is None


def test_hrr_is_estimated_with_distinct_60s_and_120s_values():
    act = {"startTimeGMT": "1970-01-01T00:00:00+00:00", "duration": 3600, "averageHR": 150, "maxHR": 170}
    pts = [[(i * 120_000), 150] for i in range(0, 30)] + [[3_600_000 + 40_000, 140], [3_600_000 + 160_000, 105], [3_600_000 + 280_000, 95]]
    pts.sort()
    res = calculate_activity_metabolic_and_recovery(act, 202, 47, None, {"heartRateValues": pts})
    assert res["hrr_60s"] is not None and res["hrr_120s"] is not None
    assert res["hrr_120s"] > res["hrr_60s"]
    assert "estimated" in res["hrr_benchmark"]


def test_sport_penalties_need_three_sessions_and_use_own_baseline():
    daily = [{"date": f"2026-11-{d:02d}", "recovery_score": 70.0} for d in range(1, 20)]
    daily[5]["recovery_score"] = 40.0  # day after a hard ride
    acts = [{"date": "2026-11-05", "activity_type": "cycling", "workout_strain": 12.0}]
    res = {r["sport_key"]: r for r in calculate_sport_strain_penalties(acts, daily)}
    assert res["cycling"]["status"] == "NOT_ENOUGH_DATA" and res["cycling"]["penalty_per_strain"] is None
    acts += [{"date": f"2026-11-{d:02d}", "activity_type": "cycling", "workout_strain": 12.0} for d in (8, 11)]
    res = {r["sport_key"]: r for r in calculate_sport_strain_penalties(acts, daily)}
    assert res["cycling"]["status"] == "OK" and res["cycling"]["sample_count"] == 3


def test_alcohol_latency_uses_personal_clean_baseline():
    t0 = 1_000_000_000
    hr = [{"value": 60, "startGMT": t0 + i * 120_000} for i in range(60)] + [{"value": 47, "startGMT": t0 + (60 + i) * 120_000} for i in range(10)]
    sleep = {"sleepHeartRate": hr}
    # HR first holds <= 49 bpm for six readings at reading 65 -> 130 min = 2.2 h after falling asleep
    res = calculate_alcohol_latency(sleep, {"alcohol": True}, 47.0, clean_baseline_hr=0.5)
    assert res["latency_hr"] == 2.2 and res["delta_latency_hr"] == 1.7   # vs own baseline, not a constant
    clean = calculate_alcohol_latency(sleep, {"alcohol": False}, 47.0)
    assert clean["latency_hr"] == 2.2 and clean["delta_latency_hr"] == 0.0


# ---- fitness / fatigue / form ----------------------------------------------------

from engine.calculators.strain import calculate_training_load_series


def test_training_load_constant_load_converges_and_form_is_neutral():
    from datetime import date, timedelta
    start = date(2026, 6, 1)
    loads = {(start + timedelta(days=i)).isoformat(): 100.0 for i in range(200)}
    res = calculate_training_load_series(loads, (start + timedelta(days=199)).isoformat())
    assert res["available"] and 95 < res["ctl"] <= 100 and 99 < res["atl"] <= 100
    assert res["zone_key"] == "NEUTRAL" and len(res["series"]) == 60


def test_training_load_hard_block_makes_form_negative_and_rest_makes_it_positive():
    from datetime import date, timedelta
    start = date(2026, 6, 1)
    loads = {(start + timedelta(days=i)).isoformat(): 80.0 for i in range(90)}
    loads.update({(start + timedelta(days=90 + i)).isoformat(): 250.0 for i in range(7)})
    hard = calculate_training_load_series(loads, (start + timedelta(days=96)).isoformat())
    assert hard["tsb"] < 0 and hard["zone_key"] in ("PRODUCTIVE", "HIGH_RISK") and hard["ramp_7d"] > 0
    rest = calculate_training_load_series(loads, (start + timedelta(days=106)).isoformat())
    assert rest["tsb"] > hard["tsb"] and rest["zone_key"] in ("FRESH", "TRANSITION", "NEUTRAL")


def test_training_load_without_data():
    assert calculate_training_load_series({}, "2026-12-03") == {"available": False}
