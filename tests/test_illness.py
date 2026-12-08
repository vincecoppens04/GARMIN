import math

from engine.calculators.illness import evaluate_illness_warning
from engine.services import notifier


def _rows(today_rhr, today_hrv, yday_rhr, yday_hrv, today_resp=14.0):
    rows = [{"date": "2026-12-10", "rhr": today_rhr, "hrv_rmssd": today_hrv, "resp_rate": today_resp},
            {"date": "2026-12-09", "rhr": yday_rhr, "hrv_rmssd": yday_hrv, "resp_rate": 14.0}]
    for i in range(60):  # normal: RHR 46-48, HRV 75-91 ms, breathing 13.6-14.4
        rows.append({"date": f"2026-{10 + i // 31:02d}-{1 + i % 28:02d}", "rhr": 46 + (i % 3),
                     "hrv_rmssd": 83 + ((i % 5) - 2) * 4, "resp_rate": 14.0 + ((i % 3) - 1) * 0.4})
    return rows


def test_normal_mornings_do_not_fire():
    assert evaluate_illness_warning(_rows(47, 84, 47, 82), "2026-12-10")["trigger"] is False


def test_two_mornings_up_and_down_fire():
    res = evaluate_illness_warning(_rows(52, 62, 51, 65), "2026-12-10")
    assert res["trigger"] and res["mode"] == "two_days"
    assert res["today"]["rhr_delta"] > 4 and res["today"]["hrv_pct"] < -20


def test_one_morning_alone_does_not_fire():
    assert evaluate_illness_warning(_rows(52, 62, 47, 84), "2026-12-10")["trigger"] is False


def test_only_rhr_up_does_not_fire():
    assert evaluate_illness_warning(_rows(53, 84, 53, 84), "2026-12-10")["trigger"] is False


def test_single_very_strong_morning_with_raised_breathing_fires():
    res = evaluate_illness_warning(_rows(56, 50, 47, 84, today_resp=16.5), "2026-12-10")
    assert res["trigger"] and res["mode"] == "strong_day" and res["today"]["resp_up"]


def test_needs_todays_data_and_a_baseline():
    assert evaluate_illness_warning(_rows(52, 62, 51, 65), "2026-12-11")["trigger"] is False
    assert evaluate_illness_warning(_rows(52, 62, 51, 65)[:15], "2026-12-10")["reason"] == "baseline still building"


def test_notification_text(monkeypatch):
    sent = {}
    monkeypatch.setattr(notifier, "send_phone_notification", lambda title, message, **k: sent.update(title=title, message=message, **k) or True)
    notifier.notify_illness_warning({"mode": "two_days", "today": {"rhr_delta": 4.6, "hrv_pct": -22, "resp_up": True}})
    assert sent["priority"] == "high"
    assert "Resting HR +5 bpm, HRV -22%, breathing rate up" in sent["message"] and "two mornings" in sent["message"]
