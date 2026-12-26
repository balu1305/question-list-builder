# Supabase Edge Functions

This project intentionally does **not** need Edge Functions.

All critical business logic runs inside PostgreSQL RPC functions in
`supabase/migrations/20261226000200_functions.sql`:

- `save_questionnaire` / `duplicate_questionnaire`
- `create_live_session` / `start_session` / `pause_session` / `resume_session` / `end_session`
- `get_public_session` / `join_session`
- `submit_answer` / `touch_participant`
- `get_session_state`

Keeping the first-submission-wins rule inside the same database transaction that
locks the session row (`SELECT ... FOR UPDATE`) is what makes the rule reliable.
An Edge Function would add a network hop without adding any guarantee.

Realtime events are broadcast directly from those database functions with
`realtime.send(...)` on the private topic `session:<session_uuid>`. Access to
that topic is checked by the `realtime.messages` RLS policies created in
`supabase/migrations/20261226000300_rls.sql`.
