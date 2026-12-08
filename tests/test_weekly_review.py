from engine.services.weekly_review import build_weekly_review


def _day(d, rec, hrv=80, sleep_h=7.5, strain=5.0, **extra):
    return {"date": f"2026-11-{d:02d}", "recovery_score": rec, "hrv_rmssd": hrv, "sleep_actual_sec": int(sleep_h * 3600),
            "sleep_need_min": 450, "day_strain": strain, **extra}


WEEK = [_day(d, 60 + d) for d in range(16, 23)]          # Mon 16 .. Sun 22
PREV = [_day(d, 60) for d in range(9, 16)]


def test_review_summarises_week_with_trend_and_best_worst():
    title, msg = build_weekly_review(WEEK, PREV, [{"duration_sec": 3600}, {"duration_sec": 1800}])
    assert "recovery 79%" in title and "▲" in title
    assert "2 workouts (90 min)" in msg
    assert "Best Sun" in msg and "lowest Mon" in msg


def test_returns_none_with_too_little_data():
    assert build_weekly_review(WEEK[:2], PREV, []) is None


def test_sleep_tip_when_short_on_sleep():
    short = [_day(d, 65, sleep_h=6.0) for d in range(16, 23)]
    _, msg = build_weekly_review(short, PREV, [])
    assert "Sleep is the lever" in msg


def test_flagged_vitals_take_priority():
    flagged = WEEK[:-1] + [_day(22, 40, health_status="WATCH")]
    _, msg = build_weekly_review(flagged, PREV, [])
    assert "flagged" in msg


def test_overload_tip_from_acwr():
    week = WEEK[:-1] + [_day(22, 70, metrics_v2={"acwr_info": {"zone_key": "OVERLOAD"}})]
    _, msg = build_weekly_review(week, PREV, [])
    assert "lighter week" in msg


def test_counts_hard_days():
    hard = [_day(d, 65, strain=14) for d in range(16, 19)] + [_day(d, 65) for d in range(19, 23)]
    _, msg = build_weekly_review(hard, PREV, [])
    assert "3 hard days" in msg
