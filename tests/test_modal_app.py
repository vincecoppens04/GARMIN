"""Backend endpoint helpers: authentication and input validation (no network)."""
import types

import pytest

modal_app = pytest.importorskip("modal_app")
HTTPException = modal_app.HTTPException


def _status(fn, *args):
    with pytest.raises(HTTPException) as exc:
        fn(*args)
    return exc.value.status_code


# ---- validation -------------------------------------------------------------

def test_bounded_accepts_and_rejects():
    ok = modal_app._bounded({"max_hr": "190"}, "max_hr", 202, 120, 230, int)
    assert ok == 190
    assert _status(modal_app._bounded, {"max_hr": 999}, "max_hr", 202, 120, 230, int) == 400
    assert _status(modal_app._bounded, {"max_hr": "abc"}, "max_hr", 202, 120, 230, int) == 400


def test_bounded_uses_default_when_missing():
    assert modal_app._bounded({}, "max_hr", 202, 120, 230, int) == 202


def test_valid_date_rules():
    assert modal_app._valid_date("2026-11-20") == "2026-11-20"
    assert _status(modal_app._valid_date, "2099-01-01") == 400   # future
    assert _status(modal_app._valid_date, "2001-01-01") == 400   # too old
    assert _status(modal_app._valid_date, "nonsense") == 400


@pytest.mark.parametrize("value,ok", [("07:00", True), ("23:59", True),
                                      ("24:00", False), ("7:00", False), ("07:60", False)])
def test_valid_hhmm(value, ok):
    if ok:
        assert modal_app._valid_hhmm(value) == value
    else:
        assert _status(modal_app._valid_hhmm, value) == 400


# ---- authentication ---------------------------------------------------------

@pytest.fixture
def auth_env(monkeypatch):
    monkeypatch.setenv("SUPABASE_URL", "https://example.supabase.co")
    monkeypatch.setenv("SUPABASE_ANON_KEY", "anon")
    monkeypatch.setenv("APP_USER_EMAIL", "Owner@Example.com")
    modal_app._TOKEN_CACHE.clear()

    def install(email=None, raises=False):
        class Auth:
            def get_user(self, token):
                if raises:
                    raise RuntimeError("bad jwt")
                return types.SimpleNamespace(user=types.SimpleNamespace(email=email))
        import supabase
        monkeypatch.setattr(supabase, "create_client",
                            lambda *a, **k: types.SimpleNamespace(auth=Auth()))
    return install


def test_missing_token_is_401(auth_env):
    assert _status(modal_app.require_auth, None) == 401
    assert _status(modal_app.require_auth, "") == 401


def test_invalid_token_is_401(auth_env):
    auth_env(raises=True)
    assert _status(modal_app.require_auth, "garbage") == 401


def test_other_users_token_is_403(auth_env):
    auth_env(email="intruder@example.com")
    assert _status(modal_app.require_auth, "valid-but-someone-else") == 403


def test_owner_token_passes_and_is_cached(auth_env):
    auth_env(email="owner@example.com")  # comparison is case-insensitive
    assert modal_app.require_auth("good") is None
    assert "good" in modal_app._TOKEN_CACHE
    auth_env(raises=True)  # a cached token must not hit Supabase again
    assert modal_app.require_auth("good") is None


def test_default_baselines_come_from_engine_dataclass():
    d = modal_app._default_baselines()
    assert d["max_hr"] == 202 and d["baselines_are_defaults"] is True
    assert "user_id" not in d



def test_json_response_is_gzipped_when_accepted():
    pytest.importorskip("fastapi")
    import gzip
    import json
    payload = {"history_records": [{"metrics_v2": {"x": "y" * 50}} for _ in range(100)]}
    zipped = modal_app._json_response(payload, "gzip, deflate, br")
    assert zipped.headers["content-encoding"] == "gzip"
    assert json.loads(gzip.decompress(zipped.body)) == payload
    plain = modal_app._json_response(payload, None)
    assert "content-encoding" not in plain.headers
    assert json.loads(plain.body) == payload
