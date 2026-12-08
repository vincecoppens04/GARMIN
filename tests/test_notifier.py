import json

from engine.services import notifier


class FakeResp:
    def __init__(self, payload, status=200):
        self._p, self.status = payload, status

    def read(self):
        return json.dumps(self._p).encode()

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


def _setup(monkeypatch, responses):
    monkeypatch.delenv("NTFY_TOPIC", raising=False)
    monkeypatch.delenv("NOTIFY_WEBHOOK_URL", raising=False)
    monkeypatch.setenv("ONESIGNAL_APP_ID", "app")
    monkeypatch.setenv("ONESIGNAL_REST_API_KEY", "key")
    monkeypatch.setenv("ONESIGNAL_EXTERNAL_ID", "user-123")
    sent = []

    def fake_urlopen(req, timeout=0):
        sent.append(json.loads(req.data.decode()))
        return FakeResp(responses[len(sent) - 1])

    monkeypatch.setattr(notifier.urllib.request, "urlopen", fake_urlopen)
    return sent


def test_targets_own_device_by_external_id(monkeypatch):
    sent = _setup(monkeypatch, [{"id": "abc", "recipients": 1}])
    assert notifier.send_phone_notification("t", "m") is True
    assert len(sent) == 1
    assert sent[0]["include_aliases"] == {"external_id": ["user-123"]}
    assert "included_segments" not in sent[0]


def test_falls_back_to_segments_when_device_not_linked_yet(monkeypatch):
    sent = _setup(monkeypatch, [{"recipients": 0, "errors": {"invalid_aliases": {}}},
                                {"id": "xyz", "recipients": 1}])
    assert notifier.send_phone_notification("t", "m") is True
    assert len(sent) == 2
    assert "include_aliases" in sent[0] and "included_segments" in sent[1]
