-- Virtual crews work in steps (owner, 2026-11-30): join a crew, accept and pay the energy, then run it, again and
-- again with no daily limit. Each successful time gives a skill point instead of 100 respect (worth the same, and
-- it adds strength). The two biggest jobs pay less now that nothing limits them. Numbers are provisional.

create table public.bot_seats (
  player_id uuid not null references public.profiles(id) on delete cascade,
  heist_id int not null references public.street_heists(id), times int not null check (times in (1, 5)),
  round_no int not null, primary key (player_id, heist_id, times));
alter table public.bot_seats enable row level security;
revoke all on public.bot_seats from anon, authenticated;

drop function public.street_bots(int, int);
drop function private.bot_go(text, int, int, int);
drop function private.bot_pay(bigint, int, text);

create function private.bot_share(h public.street_heists) returns int
language sql immutable set search_path = '' as $$ select case h.id when 5 then 10000 when 6 then 12000 else h.pay / 2 end $$;

create function private.spend_energy(p_need int) returns public.player_state
language plpgsql security definer set search_path = '' as $$
declare s public.player_state;
begin
  s := private.sync_state();
  perform private.assert_free(s);
  if s.energy < p_need then raise exception 'محتاج % طاقة.', p_need; end if;
  if s.energy >= s.max_energy then s.energy_at := now(); end if;
  update public.player_state set energy = s.energy - p_need, energy_at = s.energy_at where player_id = s.player_id returning * into s;
  return s;
end $$;

-- the roll and what follows it: money and skill points, or the police
create function private.bot_finish(p_kind text, p_times int, p_chance int, p_share bigint, p_reason text) returns json
language plpgsql security definer set search_path = '' as $$
declare s public.player_state; win boolean; mins int := 0; protected boolean; ev public.events_catalog; arm int := 0; brain int := 0;
begin
  select * into s from public.player_state where player_id = auth.uid() for update;
  win := random() * 100 < p_chance;
  if win then
    for i in 1 .. p_times loop
      if random() < 0.5 then arm := arm + 1; else brain := brain + 1; end if;
    end loop;
    update public.player_state set cash = cash + p_share, skill_arm = skill_arm + arm, skill_brain = skill_brain + brain
      where player_id = s.player_id returning * into s;
    insert into public.money_log (player_id, reason, amount, balance) values (s.player_id, p_reason, p_share, s.cash);
  else
    select p.created_at > now() - interval '3 days' into protected from public.profiles p where p.id = s.player_id;
    if not protected then
      select * into ev from public.events_catalog where kind = coalesce((private.today(s.round_no)).event, 'normal');
      mins := greatest(1, round(least(45, 5 + greatest(1, round(20 * p_times * (100 - p_chance) / 50.0)) * 2) * ev.jail_mult));
      update public.player_state set jail_until = now() + mins * interval '1 minute' where player_id = s.player_id;
    end if;
  end if;
  insert into public.bot_runs (player_id, round_no, kind, times, success) values (s.player_id, s.round_no, p_kind, p_times, win);
  select * into s from public.player_state where player_id = s.player_id;
  return json_build_object('success', win, 'chance', p_chance, 'share', case when win then p_share else 0 end, 'arm', arm, 'brain', brain,
    'times', p_times, 'jail_minutes', mins, 'state', row_to_json(s));
end $$;

create or replace function public.bot_board() returns json
language plpgsql security definer set search_path = '' as $$
declare s public.player_state; mine int; mult numeric;
begin
  select * into s from public.player_state where player_id = auth.uid();
  if not found then raise exception 'سجّل دخولك الأول.'; end if;
  mine := private.rob_power(s.player_id);
  select chance_mult into mult from public.events_catalog where kind = coalesce((private.today(s.round_no)).event, 'normal');
  return json_build_object(
    'seats', (select coalesce(json_agg(json_build_object('heist', b.heist_id, 'times', b.times)), '[]') from public.bot_seats b
      where b.player_id = s.player_id and b.round_no = s.round_no),
    'street', (select json_object_agg(h.id, json_build_object('chance', private.bot_chance(mine, h.members, h.power, 1),
      'strong', mine * h.members * 2 >= h.power, 'share', private.bot_share(h), 'need', ceil(h.power / h.members / 2.0))) from public.street_heists h),
    'gang', json_build_object('chance', private.bot_chance(mine, 3, 300, coalesce(mult, 1)), 'strong', mine >= 50));
end $$;

create function public.crew_accept(p_heist int, p_times int) returns public.player_state
language plpgsql security definer set search_path = '' as $$
declare s public.player_state; h public.street_heists;
begin
  select * into h from public.street_heists where id = p_heist;
  if not found or p_times is null or p_times not in (1, 5) then raise exception 'السرقة دي مش موجودة.'; end if;
  perform private.sync_state();
  if private.rob_power(auth.uid()) * h.members * 2 < h.power then raise exception 'قوة سرقتك لسه قليلة على السرقة دي.'; end if;
  s := private.spend_energy(20 * p_times);
  delete from public.bot_seats where player_id = s.player_id and round_no < s.round_no;
  -- a second press finds the seat taken, and the energy comes back with the error
  insert into public.bot_seats (player_id, heist_id, times, round_no) values (s.player_id, h.id, p_times, s.round_no)
    on conflict do nothing;
  if not found then raise exception 'انت قبلت خلاص. دوس نفّذ.'; end if;
  return s;
end $$;

create function public.crew_leave(p_heist int, p_times int) returns public.player_state
language plpgsql security definer set search_path = '' as $$
declare s public.player_state;
begin
  s := private.sync_state();
  delete from public.bot_seats where player_id = s.player_id and heist_id = p_heist and times = p_times and round_no = s.round_no;
  if found then
    update public.player_state set energy = energy + 20 * p_times where player_id = s.player_id returning * into s;
  end if;
  return s;
end $$;

create function public.crew_run(p_heist int, p_times int) returns json
language plpgsql security definer set search_path = '' as $$
declare s public.player_state; h public.street_heists;
begin
  s := private.sync_state();
  perform private.assert_free(s);
  delete from public.bot_seats where player_id = s.player_id and heist_id = p_heist and times = p_times and round_no = s.round_no;
  if not found then raise exception 'اقبل السرقة الأول.'; end if;
  select * into h from public.street_heists where id = p_heist;
  return private.bot_finish('street', p_times, private.bot_chance(private.rob_power(s.player_id), h.members, h.power, 1),
    private.bot_share(h)::bigint * p_times, 'street_job');
end $$;

create or replace function public.gang_bots() returns json
language plpgsql security definer set search_path = '' as $$
declare m public.gang_members; s public.player_state; mine int; mult numeric; r jsonb;
begin
  s := private.sync_state();
  m := private.my_seat();
  if exists (select 1 from public.gang_seats where player_id = s.player_id and round_no = s.round_no) then
    raise exception 'انت داخل في السرقة مع الشلّة. انسحب الأول.';
  end if;
  mine := private.rob_power(s.player_id);
  if mine < 50 then raise exception 'قوة سرقتك لسه قليلة على السرقة دي.'; end if;
  s := private.spend_energy(20);
  select chance_mult into mult from public.events_catalog where kind = coalesce((private.today(s.round_no)).event, 'normal');
  r := private.bot_finish('gang', 1, private.bot_chance(mine, 3, 300, coalesce(mult, 1)), 2100, 'gang_job')::jsonb;
  if (r->>'success')::boolean then
    update public.gangs set vault = vault + 700 where id = m.gang_id;
    perform private.gang_note(m.gang_id, s.player_id, 'job', 700);
  else
    perform private.gang_note(m.gang_id, s.player_id, 'job_fail', 0);
  end if;
  return (r || jsonb_build_object('vault', case when (r->>'success')::boolean then 700 else 0 end))::json;
end $$;

drop function private.bot_left(uuid, int);

do $p$
declare def text := pg_get_functiondef('public.reset_account()'::regprocedure);
begin
  if position('delete from public.street_seats where player_id = uid;' in def) = 0 then raise exception 'reset_account is not the expected version'; end if;
  execute replace(def, 'delete from public.street_seats where player_id = uid;', 'delete from public.street_seats where player_id = uid;
  delete from public.bot_seats where player_id = uid;');
end $p$;

revoke execute on function private.bot_share(public.street_heists), private.spend_energy(int),
  private.bot_finish(text, int, int, bigint, text) from public, anon, authenticated;
revoke execute on function public.crew_accept(int, int), public.crew_leave(int, int), public.crew_run(int, int) from public, anon;
grant execute on function public.crew_accept(int, int), public.crew_leave(int, int), public.crew_run(int, int) to authenticated;
