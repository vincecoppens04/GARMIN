from engine.models.day_record import DayRecord
from engine.models.activity_record import ActivityRecord
from engine.models.user_baselines import UserBaselines
from engine.config import load_env, safe_round, today_local

# Heavy modules (garminconnect, supabase, ...) are imported lazily on first use, so the
# calculators/models stay importable without them - and, unlike a blanket
# `except ImportError: pass`, a genuinely broken import now raises where it is used.
_LAZY = {
    "process_day": "engine.orchestrator",
    "GarminConnector": "engine.connectors.garmin",
    "get_garmin_client": "engine.connectors.garmin",
    "SupabaseConnector": "engine.connectors.supabase",
    "get_supabase_client": "engine.connectors.supabase",
    "send_phone_notification": "engine.services.notifier",
    "notify_morning_sync_reminder": "engine.services.notifier",
    "notify_morning_readiness": "engine.services.notifier",
    "notify_evening_sync_reminder": "engine.services.notifier",
    "notify_evening_bedtime": "engine.services.notifier",
    "notify_illness_warning": "engine.services.notifier",
    "AICoach": "engine.services.ai_coach",
    "build_weekly_review": "engine.services.weekly_review",
    "generate_ai_briefing": "engine.services.ai_coach",
}


def __getattr__(name):
    module = _LAZY.get(name)
    if module is None:
        raise AttributeError(f"module 'engine' has no attribute {name!r}")
    import importlib
    return getattr(importlib.import_module(module), name)


def calculate_habit_correlations(supabase, user_id: str):
    from engine.connectors.supabase import SupabaseConnector
    from engine.calculators.habits import calculate_habit_correlations_from_records
    connector = SupabaseConnector(client=supabase, user_id=user_id)
    history = connector.get_daily_history(today_local().isoformat(), limit=60)
    habits = connector.get_habit_logs(today_local().isoformat(), lookback=60)
    return calculate_habit_correlations_from_records(habits, history)

__all__ = [
    "process_day",
    "DayRecord",
    "ActivityRecord",
    "UserBaselines",
    "GarminConnector",
    "get_garmin_client",
    "SupabaseConnector",
    "get_supabase_client",
    "calculate_habit_correlations",
    "send_phone_notification",
    "notify_morning_sync_reminder",
    "notify_morning_readiness",
    "notify_evening_sync_reminder",
    "notify_evening_bedtime",
    "AICoach",
    "generate_ai_briefing",
    "load_env",
    "safe_round",
]
