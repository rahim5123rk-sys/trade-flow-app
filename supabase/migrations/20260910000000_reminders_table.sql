-- Personal reminders, in the spirit of Apple's Reminders app: a title, an
-- optional note, an optional due date/time and an optional repeat rule.
--
-- Delivery is a local notification scheduled on the device that owns the
-- reminder (see scheduleReminderNotification in src/services/notifications.ts).
-- The row is the source of truth so the list survives reinstalls and follows
-- the user between devices; `notification_id` records which local notification
-- the current device scheduled, so it can be cancelled or rescheduled on edit.
--
-- Scoped to the owner, not the company: these are personal, unlike jobs.

create table if not exists public.reminders (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  notes text,
  due_at timestamptz,
  -- 'none' | 'daily' | 'weekly' | 'monthly' | 'yearly'
  repeat_rule text not null default 'none'
    check (repeat_rule in ('none', 'daily', 'weekly', 'monthly', 'yearly')),
  completed_at timestamptz,
  -- Identifier returned by expo-notifications on the scheduling device.
  notification_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.reminders enable row level security;

create policy "Users can manage their own reminders"
  on public.reminders for all
  using (
    company_id in (select company_id from public.profiles where id = auth.uid())
    and user_id = auth.uid()
  )
  with check (
    company_id in (select company_id from public.profiles where id = auth.uid())
    and user_id = auth.uid()
  );

-- Drives the default list query: a user's outstanding reminders by due date.
create index if not exists idx_reminders_user_due
  on public.reminders(user_id, company_id, completed_at, due_at);

-- Keep updated_at honest without relying on every client to set it.
create or replace function public.set_reminders_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists reminders_set_updated_at on public.reminders;
create trigger reminders_set_updated_at
  before update on public.reminders
  for each row
  execute function public.set_reminders_updated_at();

comment on table public.reminders is
  'Personal reminders owned by a single user. Notified via a local notification scheduled on-device; notification_id tracks the current schedule so edits can cancel and re-arm it.';
