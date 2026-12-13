from engine.orchestrator import process_day

USER_ID = "00000000-0000-0000-0000-000000000001"


def test_process_day_with_no_garmin_data_does_not_crash(fake_garmin, fake_supabase):
    """A day where the watch has not synced yet must still produce a record."""
    summary = process_day("2026-11-20", garmin=fake_garmin,
                          supabase_tuple=(fake_supabase, USER_ID), quiet=True)
    assert isinstance(summary, dict)
    rows = fake_supabase.upserts.get("daily_summaries", [])
    assert len(rows) == 1
    assert rows[0]["date"] == "2026-11-20"
    assert rows[0]["user_id"] == USER_ID


def test_process_day_is_idempotent_per_date(fake_garmin, fake_supabase):
    for _ in range(2):
        process_day("2026-11-20", garmin=fake_garmin,
                    supabase_tuple=(fake_supabase, USER_ID), quiet=True)
    dates = {r["date"] for r in fake_supabase.upserts["daily_summaries"]}
    assert dates == {"2026-11-20"}  # same key both times -> upsert, not duplicate days


def test_process_day_maps_garmin_vitals_into_record(fake_supabase):
    from tests.conftest import FakeGarmin
    garmin = FakeGarmin(
        sleep={"dailySleepDTO": {"sleepTimeSeconds": 27000, "deepSleepSeconds": 5400,
                                 "lightSleepSeconds": 15000, "remSleepSeconds": 6000,
                                 "awakeSleepSeconds": 600}},
        hrv={"hrvSummary": {"lastNightAvg": 77, "weeklyAvg": 75, "status": "BALANCED",
                            "baseline": {"balancedLow": 70, "balancedUpper": 100}}},
    )
    process_day("2026-11-20", garmin=garmin, supabase_tuple=(fake_supabase, USER_ID), quiet=True)
    row = fake_supabase.upserts["daily_summaries"][0]
    assert row["sleep_actual_sec"] == 27000
    assert row["hrv_rmssd"] == 77
    assert row["rhr"] == 50


def test_process_day_survives_garmin_nulls(fake_supabase):
    """Regression: evening_sync crashed when Garmin returned "heartRateValues": null."""
    from tests.conftest import FakeGarmin

    class NullGarmin(FakeGarmin):
        def get_heart_rates(self, d):
            return {"heartRateValues": None, "restingHeartRate": None}

        def get_rhr_day(self, d):
            return {"allMetrics": None, "statistics": None}

        def get_all_day_stress(self, d):
            return {"stressValuesArray": None}

        def get_training_status(self, d):
            return {"mostRecentVO2Max": None}

    summary = process_day("2026-11-20", garmin=NullGarmin(), supabase_tuple=(fake_supabase, USER_ID), quiet=True)
    assert isinstance(summary, dict)
    assert fake_supabase.upserts["daily_summaries"][0]["day_strain"] == 0.0


def test_freshness_and_strain_tolerate_null_entries():
    from engine.calculators.strain import calculate_strain_and_curve, check_hr_sync_freshness
    hr = {"heartRateValues": [None, [None, 80], [1_000_000, None], [1_120_000, 150], [1_240_000, 152]]}
    strain, curve = calculate_strain_and_curve(hr, 47, 202, "1970-01-01")
    assert strain >= 0 and len(curve) == 96
    assert check_hr_sync_freshness({"heartRateValues": None}, "1970-01-01")["is_today"] is False


def test_rhr_is_read_from_metrics_map(fake_supabase):
    from tests.conftest import FakeGarmin
    g = FakeGarmin()  # its get_rhr_day returns allMetrics.metricsMap.WELLNESS_RESTING_HEART_RATE = 50
    process_day("2026-11-20", garmin=g, supabase_tuple=(fake_supabase, USER_ID), quiet=True)
    assert fake_supabase.upserts["daily_summaries"][0]["rhr"] == 50
