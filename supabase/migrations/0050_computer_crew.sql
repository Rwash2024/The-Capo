-- Group robberies could never fill up with so few players (owner, 2026-11-30). A computer crew, "رجالة المعلّم",
-- takes the empty places: each of them brings 80% of a member's share of the power, the player runs at once and
-- alone, takes half the money and 100 respect, five times in a game day over both kinds. Numbers are provisional.

create table public.bot_runs (
  id bigint generated always as identity primary key,
  player_id uuid not null references public.profiles(id) on delete cascade,
  round_no int not null, kind text not null check (kind in ('street', 'gang')), times int not null,
  success boolean not null, at timestamptz not null default now());
create index on public.bot_runs (player_id, at);
alter table public.bot_runs enable row level security;
revoke all on public.bot_runs from anon, authenticated;

create function private.bot_left(p_player uuid, p_round int) returns int
language sql stable security definer set search_path = '' as $$
  select greatest(0, 5 - coalesce(sum(times), 0))::int from public.bot_runs
  where player_id = p_player and at >= (private.game_day(p_round)).starts
$$;

-- the player and the crew, against what the job needs
create function private.bot_chance(p_mine int, p_members int, p_power int, p_mult numeric) returns int
language sql immutable set search_path = '' as $$
  select greatest(5, least(100, round((p_mine + (p_members - 1) * 0.8 * p_power / p_members) / p_power * 100 * p_mult)))::int
$$;

create function public.bot_board() returns json
language plpgsql security definer set search_path = '' as $$
declare s public.player_state; mine int; mult numeric;
begin
  select * into s from public.player_state where player_id = auth.uid();
  if not found then raise exception 'سجّل دخولك الأول.'; end if;
  mine := private.rob_power(s.player_id);
  select chance_mult into mult from public.events_catalog where kind = coalesce((private.today(s.round_no)).event, 'normal');
  return json_build_object('left', private.bot_left(s.player_id, s.round_no),
    'street', (select json_object_agg(h.id, json_build_object('chance', private.bot_chance(mine, h.members, h.power, 1),
      'strong', mine * h.members * 2 >= h.power)) from public.street_heists h),
    'gang', json_build_object('chance', private.bot_chance(mine, 3, 300, coalesce(mult, 1)), 'strong', mine >= 50));
end $$;

-- the part both kinds share: pay the energy, roll, and jail on failure like any group robbery
create function private.bot_go(p_kind text, p_times int, p_chance int, p_jail_base int) returns json
language plpgsql security definer set search_path = '' as $$
declare s public.player_state; need int := 20 * p_times; win boolean; mins int := 0; protected boolean; ev public.events_catalog;
begin
  s := private.sync_state();
  perform private.assert_free(s);
  if private.bot_left(s.player_id, s.round_no) < p_times then
    raise exception 'رجالة المعلّم بيطلعوا معاك 5 مرات بس في يوم اللعبة.';
  end if;
  if s.energy < need then raise exception 'محتاج % طاقة.', need; end if;
  if s.energy >= s.max_energy then s.energy_at := now(); end if;
  update public.player_state set energy = s.energy - need, energy_at = s.energy_at where player_id = s.player_id;
  win := random() * 100 < p_chance;
  if not win then
    select p.created_at > now() - interval '3 days' into protected from public.profiles p where p.id = s.player_id;
    if not protected then
      select * into ev from public.events_catalog where kind = coalesce((private.today(s.round_no)).event, 'normal');
      mins := greatest(1, round(least(45, 5 + greatest(1, round(p_jail_base * p_times * (100 - p_chance) / 50.0)) * 2) * ev.jail_mult));
      update public.player_state set jail_until = now() + mins * interval '1 minute' where player_id = s.player_id;
    end if;
  end if;
  insert into public.bot_runs (player_id, round_no, kind, times, success) values (s.player_id, s.round_no, p_kind, p_times, win);
  return json_build_object('win', win, 'jail', mins);
end $$;

create function private.bot_pay(p_share bigint, p_respect int, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.player_state;
begin
  update public.player_state set cash = cash + p_share, fame = fame + p_respect where player_id = auth.uid() returning * into s;
  insert into public.money_log (player_id, reason, amount, balance) values (s.player_id, p_reason, p_share, s.cash);
end $$;

create function public.street_bots(p_heist int, p_times int) returns json
language plpgsql security definer set search_path = '' as $$
declare h public.street_heists; mine int; chance int; r json; win boolean; share bigint; s public.player_state;
begin
  select * into h from public.street_heists where id = p_heist;
  if not found or p_times is null or p_times not in (1, 5) then raise exception 'السرقة دي مش موجودة.'; end if;
  perform private.sync_state();
  mine := private.rob_power(auth.uid());
  if mine * h.members * 2 < h.power then raise exception 'قوة سرقتك لسه قليلة على السرقة دي.'; end if;
  chance := private.bot_chance(mine, h.members, h.power, 1);
  r := private.bot_go('street', p_times, chance, 20);
  win := (r->>'win')::boolean;
  share := case when win then h.pay::bigint * p_times / 2 else 0 end;
  if win then perform private.bot_pay(share, 100 * p_times, 'street_job'); end if;
  select * into s from public.player_state where player_id = auth.uid();
  return json_build_object('success', win, 'chance', chance, 'share', share, 'respect', case when win then 100 * p_times else 0 end,
    'times', p_times, 'jail_minutes', (r->>'jail')::int, 'state', row_to_json(s));
end $$;

create function public.gang_bots() returns json
language plpgsql security definer set search_path = '' as $$
declare m public.gang_members; mine int; chance int; mult numeric; r json; win boolean; s public.player_state;
begin
  s := private.sync_state();
  m := private.my_seat();
  if exists (select 1 from public.gang_seats where player_id = auth.uid() and round_no = s.round_no) then
    raise exception 'انت داخل في السرقة مع الشلّة. انسحب الأول.';
  end if;
  mine := private.rob_power(auth.uid());
  if mine < 50 then raise exception 'قوة سرقتك لسه قليلة على السرقة دي.'; end if;
  select chance_mult into mult from public.events_catalog where kind = coalesce((private.today(s.round_no)).event, 'normal');
  chance := private.bot_chance(mine, 3, 300, coalesce(mult, 1));
  r := private.bot_go('gang', 1, chance, 20);
  win := (r->>'win')::boolean;
  if win then
    perform private.bot_pay(2100, 100, 'gang_job');
    update public.gangs set vault = vault + 700 where id = m.gang_id;
    perform private.gang_note(m.gang_id, auth.uid(), 'job', 700);
  else
    perform private.gang_note(m.gang_id, auth.uid(), 'job_fail', 0);
  end if;
  select * into s from public.player_state where player_id = auth.uid();
  return json_build_object('success', win, 'chance', chance, 'share', case when win then 2100 else 0 end,
    'vault', case when win then 700 else 0 end, 'respect', case when win then 100 else 0 end,
    'jail_minutes', (r->>'jail')::int, 'state', row_to_json(s));
end $$;

-- a job done with the computer crew counts as a group robbery too
create or replace function private.group_jobs_done(p_player uuid, p_round int) returns int
language sql stable security definer set search_path = '' as $$
  select (select count(*) from public.gang_runs g where g.player_id = p_player and g.at >= (select starts_at from public.rounds where no = p_round))::int
    + (select count(*) from public.street_news n where n.player_id = p_player and n.at >= (select starts_at from public.rounds where no = p_round))::int
    + (select count(*) from public.bot_runs b where b.player_id = p_player and b.success and b.round_no = p_round
        and b.at > coalesce((select reset_at from public.profiles where id = p_player), '-infinity'))::int
$$;

revoke execute on function private.bot_left(uuid, int), private.bot_chance(int, int, int, numeric),
  private.bot_go(text, int, int, int), private.bot_pay(bigint, int, text) from public, anon, authenticated;
revoke execute on function public.bot_board(), public.street_bots(int, int), public.gang_bots() from public, anon;
grant execute on function public.bot_board(), public.street_bots(int, int), public.gang_bots() to authenticated;
