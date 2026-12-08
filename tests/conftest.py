import pytest


class FakeResult:
    def __init__(self, data):
        self.data = data


class FakeQuery:
    """Chainable stand-in for supabase-py's query builder; records upserts."""

    def __init__(self, db, table):
        self.db, self.table_name, self._write = db, table, None

    def __getattr__(self, name):
        def chain(*args, **kwargs):
            if name == "upsert":
                self._write = (args[0] if args else kwargs.get("json"))
            return self
        return chain

    def execute(self):
        if self._write is not None:
            self.db.upserts.setdefault(self.table_name, []).append(self._write)
            return FakeResult([self._write])
        return FakeResult(self.db.rows.get(self.table_name, []))


class FakeSupabase:
    def __init__(self, rows=None):
        self.rows = rows or {}
        self.upserts = {}

    def table(self, name):
        return FakeQuery(self, name)


@pytest.fixture
def fake_supabase():
    return FakeSupabase()


class FakeGarmin:
    """Minimal garminconnect.Garmin double returning synthetic, non-personal data."""

    def __init__(self, sleep=None, hrv=None, hr=None):
        self._sleep, self._hrv, self._hr = sleep, hrv, hr

    def get_sleep_data(self, d):
        return self._sleep or {}

    def get_hrv_data(self, d):
        return self._hrv or {}

    def get_heart_rates(self, d):
        return self._hr or {}

    def get_rhr_day(self, d):
        return {"allMetrics": {"metricsMap": {"WELLNESS_RESTING_HEART_RATE": [{"value": 50}]}}}

    def get_all_day_stress(self, d):
        return {}

    def get_stress_data(self, d):
        return {}

    def get_activities_by_date(self, a, b):
        return []

    def get_training_status(self, d):
        return {}

    def get_user_summary(self, d):
        return {"totalKilocalories": 2741, "activeKilocalories": 587, "bmrKilocalories": 2154}


@pytest.fixture
def fake_garmin():
    return FakeGarmin()
