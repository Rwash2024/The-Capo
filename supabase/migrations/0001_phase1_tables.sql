-- Phase 1 tables. Clients can only read; every change goes through the functions in 0002.
create schema if not exists private;
revoke all on schema private from anon, authenticated;

create table public.rounds (
  no int primary key,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  break_until timestamptz not null,
  check (starts_at < ends_at and ends_at <= break_until)
);

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  name text not null,
  class text not null check (class in ('الحرامي','البلطجي','التاجر','المخلّص')),
  female boolean not null default false,
  created_at timestamptz not null default now()
);
create unique index profiles_name_key on public.profiles (lower(name));

create table public.player_state (
  player_id uuid primary key references public.profiles (id) on delete cascade,
  round_no int not null references public.rounds (no),
  level int not null default 1,
  respect int not null default 0 check (respect >= 0),
  skill_arm int not null default 10,
  skill_brain int not null default 10,
  skill_charisma int not null default 5,
  cash bigint not null default 1000 check (cash >= 0),
  energy int not null default 50 check (energy >= 0),
  max_energy int not null default 50,
  coupons int not null default 7 check (coupons >= 0),
  max_coupons int not null default 10,
  fullness int not null default 0 check (fullness between 0 and 100),
  health int not null default 100 check (health between 0 and 100),
  jail_until timestamptz,
  asleep_until timestamptz,
  energy_at timestamptz not null default now(),
  coupons_at timestamptz not null default now(),
  fullness_at timestamptz not null default now()
);
create index player_state_rank on public.player_state (round_no, respect desc);

create table public.operations (
  id int primary key,
  district text not null,
  name text not null,
  energy int not null check (energy > 0),
  power int not null check (power > 0)
);

create table public.menu_items (
  id int primary key,
  venue text not null check (venue in ('cafe','food')),
  name text not null,
  note text not null,
  energy int not null,
  price int not null,
  fill int not null
);

create table public.robbery_log (
  id bigint generated always as identity primary key,
  player_id uuid not null references public.profiles (id) on delete cascade,
  operation_id int not null references public.operations (id),
  success boolean not null,
  reward bigint not null default 0,
  created_at timestamptz not null default now()
);
create index robbery_log_player on public.robbery_log (player_id, created_at desc);
create index robbery_log_operation on public.robbery_log (operation_id);

create table public.money_log (
  id bigint generated always as identity primary key,
  player_id uuid not null references public.profiles (id) on delete cascade,
  reason text not null,
  amount bigint not null,
  balance bigint not null,
  created_at timestamptz not null default now()
);
create index money_log_player on public.money_log (player_id, created_at desc);

alter table public.rounds enable row level security;
alter table public.profiles enable row level security;
alter table public.player_state enable row level security;
alter table public.operations enable row level security;
alter table public.menu_items enable row level security;
alter table public.robbery_log enable row level security;
alter table public.money_log enable row level security;

-- no client ever writes a table directly
revoke all on public.rounds, public.profiles, public.player_state, public.operations,
  public.menu_items, public.robbery_log, public.money_log from anon, authenticated;
grant select on public.rounds, public.profiles, public.player_state, public.operations,
  public.menu_items, public.robbery_log, public.money_log to authenticated;

create policy read_rounds on public.rounds for select to authenticated using (true);
create policy read_profiles on public.profiles for select to authenticated using (true);
create policy read_operations on public.operations for select to authenticated using (true);
create policy read_menu on public.menu_items for select to authenticated using (true);
create policy read_own_state on public.player_state for select to authenticated using (player_id = (select auth.uid()));
create policy read_own_robberies on public.robbery_log for select to authenticated using (player_id = (select auth.uid()));
create policy read_own_money on public.money_log for select to authenticated using (player_id = (select auth.uid()));

-- the helper that auto-enables RLS is an event trigger; nobody needs to call it
revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
