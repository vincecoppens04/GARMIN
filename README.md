# GARMIN
Transforming Garmin wearable data into insights

## Maintenance notes
- **CSS**: Tailwind is built locally. After changing classes in `index.html` or `js/`, run `npm run build:css`.
- **Dependencies** are exact-pinned (`requirements.txt`, Modal image in `modal_app.py`). Upgrade `garminconnect` deliberately and test a sync first.
- **Backups**: `weekly_backup` writes JSON to the Modal volume `augur-backups` (Sundays 03:00). Download with `modal volume get augur-backups /`.
- **Failure alerts**: a failed morning/evening sync or backup sends a high-priority push after 3 attempts.
- **Offline**: `OneSignalSDKWorker.js` is both the push worker and the offline cache. Bump `SHELL_CACHE` there to force clients to refresh.
- **Tests**: `pip install -r requirements-dev.txt`, then `npm test` (pytest: engine, orchestrator, notifier, backend auth/validation) and `npm run test:js` (checks every `data-action` in the markup has a handler).
- **Markup events**: no inline `onclick`. Use `data-action="fn" data-args='["x"]'` and register `fn` in `registerActions({...})` in `js/app.js` (see `js/events.js`).
- **Fuel (food log, paused by default)**: run `supabase_migration_v4.sql`, then switch on "Show Fuel tab" in Settings. Estimates come from a built-in food list in the browser (`js/food/`), no paid API.
