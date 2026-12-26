-- ============================================================================
-- Local development seed for Pulseboard
--
-- Run automatically by `supabase db reset` (Supabase CLI) on a LOCAL project.
-- Do not run this against production: it creates a well-known demo account.
--
-- Demo host credentials:
--   Email:    host@example.com
--   Password: demo-password-123
--
-- The signup trigger on auth.users creates the matching public.profiles row.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- Demo host auth user (email/password provider, already confirmed)
-- ----------------------------------------------------------------------------
insert into auth.users (
  instance_id,
  id,
  aud,
  role,
  email,
  encrypted_password,
  email_confirmed_at,
  confirmation_sent_at,
  raw_app_meta_data,
  raw_user_meta_data,
  created_at,
  updated_at,
  confirmation_token,
  email_change,
  email_change_token_new,
  recovery_token
)
values (
  '00000000-0000-0000-0000-000000000000',
  'a0000000-0000-4000-8000-000000000001',
  'authenticated',
  'authenticated',
  'host@example.com',
  extensions.crypt('demo-password-123', extensions.gen_salt('bf')),
  now(),
  now(),
  '{"provider":"email","providers":["email"]}'::jsonb,
  '{"display_name":"Demo Host","email_verified":true}'::jsonb,
  now(),
  now(),
  '',
  '',
  '',
  ''
)
on conflict (id) do nothing;

-- Email identity so Supabase Auth can sign the demo host in with a password.
insert into auth.identities (
  id,
  user_id,
  identity_data,
  provider,
  provider_id,
  last_sign_in_at,
  created_at,
  updated_at
)
values (
  'a0000000-0000-4000-8000-000000000002',
  'a0000000-0000-4000-8000-000000000001',
  jsonb_build_object(
    'sub', 'a0000000-0000-4000-8000-000000000001',
    'email', 'host@example.com',
    'email_verified', true,
    'phone_verified', false
  ),
  'email',
  'a0000000-0000-4000-8000-000000000001',
  now(),
  now(),
  now()
)
on conflict (id) do nothing;

-- ----------------------------------------------------------------------------
-- Sample questionnaire owned by the demo host
-- ----------------------------------------------------------------------------
insert into public.questionnaires (id, host_id, title, description)
values (
  'a0000000-0000-4000-8000-000000000101',
  'a0000000-0000-4000-8000-000000000001',
  'Sprint retro - quick round',
  'A short collaborative retro. Anyone in the session can answer the current question; the first valid answer wins and moves the group to the next question.'
)
on conflict (id) do update
set host_id = excluded.host_id,
    title = excluded.title,
    description = excluded.description;

delete from public.questions
where questionnaire_id = 'a0000000-0000-4000-8000-000000000101';

insert into public.questions (
  id,
  questionnaire_id,
  question_text,
  helper_text,
  display_order
)
values (
  'a0000000-0000-4000-8000-000000000201',
  'a0000000-0000-4000-8000-000000000101',
  'What went well this sprint that we should keep doing?',
  'One concrete practice or moment is perfect.',
  1
),
(
  'a0000000-0000-4000-8000-000000000202',
  'a0000000-0000-4000-8000-000000000101',
  'What slowed the team down?',
  'Be specific about the blocker, not the person.',
  2
),
(
  'a0000000-0000-4000-8000-000000000203',
  'a0000000-0000-4000-8000-000000000101',
  'What is one small experiment we could try next sprint?',
  'Keep it small enough to finish in a single sprint.',
  3
),
(
  'a0000000-0000-4000-8000-000000000204',
  'a0000000-0000-4000-8000-000000000101',
  'Who should we thank for going out of their way to help?',
  'Name one person and what they did.',
  4
);

commit;
