-- Phase 1 game actions. Server time and server dice only.

-- locks the caller's row and applies what time gave back: energy +1/3 min, coupon +1/hour, fullness -1/2 min
create function private.sync_state() returns public.player_state
language plpgsql security definer set search_path = '' as $$
declare s public.player_state; n int; t timestamptz := now();
begin
  if auth.uid() is null then raise exception 'سجّل دخولك الأول.'; end if;
  select * into s from public.player_state where player_id = auth.uid() for update;
  if not found then raise exception 'مفيش لاعب بالحساب ده لسه.'; end if;

  n := floor(extract(epoch from t - s.energy_at) / 180);
  if n > 0 then
    s.energy := greatest(s.energy, least(s.max_energy, s.energy + n));
    s.energy_at := s.energy_at + n * interval '180 seconds';
  end if;
  n := floor(extract(epoch from t - s.coupons_at) / 3600);
  if n > 0 then
    s.coupons := greatest(s.coupons, least(s.max_coupons, s.coupons + n));
    s.coupons_at := s.coupons_at + n * interval '1 hour';
  end if;
  n := floor(extract(epoch from t - s.fullness_at) / 120);
  if n > 0 then
    s.fullness := greatest(0, s.fullness - n);
    s.fullness_at := s.fullness_at + n * interval '120 seconds';
  end if;

  update public.player_state set energy = s.energy, energy_at = s.energy_at, coupons = s.coupons,
    coupons_at = s.coupons_at, fullness = s.fullness, fullness_at = s.fullness_at
    where player_id = s.player_id;
  return s;
end $$;

-- raises when the player can't act right now
create function private.assert_free(s public.player_state) returns void
language plpgsql set search_path = '' as $$
begin
  if exists (select 1 from public.rounds r where r.no = s.round_no and now() >= r.ends_at) then
    raise exception 'الجولة خلصت. استنى الجولة الجاية.';
  end if;
  if s.jail_until > now() then raise exception 'انت في الحجز دلوقتي.'; end if;
  if s.asleep_until > now() then raise exception 'انت متخم ونايم دلوقتي.'; end if;
end $$;

create function public.create_player(p_name text, p_class text, p_female boolean default false)
returns public.player_state
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); nm text := btrim(p_name); r int; s public.player_state;
begin
  if uid is null then raise exception 'سجّل دخولك الأول.'; end if;
  if exists (select 1 from public.profiles where id = uid) then raise exception 'عندك لاعب بالفعل.'; end if;
  if nm is null or char_length(nm) < 3 or char_length(nm) > 16 or nm !~ '^[ء-ْA-Za-z0-9_ ]+$' or nm ~ '  ' then
    raise exception 'الاسم من 3 لـ 16 حرف: عربي أو إنجليزي وأرقام و _ بس.';
  end if;
  if exists (select 1 from public.profiles where lower(name) = lower(nm)) then raise exception 'الاسم ده محجوز، جرّب غيره.'; end if;
  select no into r from public.rounds where now() >= starts_at and now() < break_until order by no desc limit 1;
  if r is null then raise exception 'مفيش جولة شغالة دلوقتي.'; end if;
  insert into public.profiles (id, name, class, female) values (uid, nm, p_class, coalesce(p_female, false));
  insert into public.player_state (player_id, round_no) values (uid, r) returning * into s;
  insert into public.money_log (player_id, reason, amount, balance) values (uid, 'start', s.cash, s.cash);
  return s;
end $$;

create function public.my_state() returns public.player_state
language sql security definer set search_path = '' as $$ select * from private.sync_state() $$;

create function public.rob(p_operation int) returns json
language plpgsql security definer set search_path = '' as $$
declare s public.player_state; o public.operations; chance int; win boolean; gain bigint := 0;
  skill text; mins int; protected boolean;
begin
  s := private.sync_state();
  perform private.assert_free(s);
  select * into o from public.operations where id = p_operation;
  if not found then raise exception 'العملية دي مش موجودة.'; end if;
  if s.energy < o.energy then raise exception 'الطاقة مش كفاية.'; end if;

  chance := greatest(5, least(100, round((s.skill_arm + s.skill_brain)::numeric / o.power * 100)));
  win := random() * 100 < chance;
  -- energy refills from this moment if it was full
  if s.energy >= s.max_energy then s.energy_at := now(); end if;
  s.energy := s.energy - o.energy;

  if win then
    gain := round(o.power * o.energy * 3 * (0.8 + random() * 0.4));
    s.cash := s.cash + gain;
    s.respect := s.respect + o.energy * 2;
    if random() < 0.5 then s.skill_arm := s.skill_arm + 1; skill := 'arm';
    else s.skill_brain := s.skill_brain + 1; skill := 'brain'; end if;
    insert into public.money_log (player_id, reason, amount, balance) values (s.player_id, 'robbery', gain, s.cash);
  else
    -- new players are not jailed in their first 3 days
    select p.created_at > now() - interval '3 days' into protected from public.profiles p where p.id = s.player_id;
    if not protected then
      mins := greatest(2, least(45, 5 + greatest(1, round(o.energy * (100 - chance) / 50.0)) * 2));
      s.jail_until := now() + mins * interval '1 minute';
    end if;
  end if;

  update public.player_state set energy = s.energy, energy_at = s.energy_at, cash = s.cash, respect = s.respect,
    skill_arm = s.skill_arm, skill_brain = s.skill_brain, jail_until = s.jail_until where player_id = s.player_id;
  insert into public.robbery_log (player_id, operation_id, success, reward) values (s.player_id, o.id, win, gain);
  return json_build_object('success', win, 'chance', chance, 'reward', gain, 'skill', skill,
    'jail_minutes', coalesce(mins, 0), 'state', row_to_json(s));
end $$;

create function public.order_item(p_item int) returns public.player_state
language plpgsql security definer set search_path = '' as $$
declare s public.player_state; m public.menu_items;
begin
  s := private.sync_state();
  perform private.assert_free(s);
  select * into m from public.menu_items where id = p_item;
  if not found then raise exception 'الصنف ده مش في المنيو.'; end if;
  if s.energy >= s.max_energy then raise exception 'طاقتك مليانة.'; end if;
  if m.venue = 'cafe' and s.coupons < 1 then raise exception 'خلصت كوبوناتك.'; end if;
  if s.cash < m.price then raise exception 'فلوسك مش كفاية.'; end if;

  if m.venue = 'cafe' then
    if s.coupons >= s.max_coupons then s.coupons_at := now(); end if;
    s.coupons := s.coupons - 1;
  end if;
  if s.fullness = 0 then s.fullness_at := now(); end if;
  s.cash := s.cash - m.price;
  s.energy := least(s.max_energy, s.energy + m.energy);
  s.fullness := least(100, s.fullness + m.fill);
  if s.fullness >= 100 then s.asleep_until := now() + interval '30 minutes'; end if;

  update public.player_state set cash = s.cash, energy = s.energy, coupons = s.coupons, coupons_at = s.coupons_at,
    fullness = s.fullness, fullness_at = s.fullness_at, asleep_until = s.asleep_until where player_id = s.player_id;
  insert into public.money_log (player_id, reason, amount, balance) values (s.player_id, 'order:' || m.id, -m.price, s.cash);
  return s;
end $$;

create function public.pay_bail() returns public.player_state
language plpgsql security definer set search_path = '' as $$
declare s public.player_state; cost bigint;
begin
  s := private.sync_state();
  if s.jail_until is null or s.jail_until <= now() then raise exception 'انت مش في الحجز.'; end if;
  cost := greatest(100, ceil(extract(epoch from s.jail_until - now()) / 60) * 150);
  if s.cash < cost then raise exception 'فلوسك مش كفاية للكفالة.'; end if;
  s.cash := s.cash - cost;
  s.jail_until := null;
  update public.player_state set cash = s.cash, jail_until = null where player_id = s.player_id;
  insert into public.money_log (player_id, reason, amount, balance) values (s.player_id, 'bail', -cost, s.cash);
  return s;
end $$;

create function public.leaderboard()
returns table (name text, class text, female boolean, level int, respect int)
language sql security definer stable set search_path = '' as $$
  select p.name, p.class, p.female, s.level, s.respect
  from public.player_state s join public.profiles p on p.id = s.player_id
  where auth.uid() is not null
    and s.round_no = (select max(r.no) from public.rounds r where r.starts_at <= now())
  order by s.respect desc, p.created_at
  limit 100
$$;

revoke execute on function private.sync_state(), private.assert_free(public.player_state) from public, anon, authenticated;
revoke execute on function public.create_player(text, text, boolean), public.my_state(), public.rob(int),
  public.order_item(int), public.pay_bail(), public.leaderboard() from public, anon;
grant execute on function public.create_player(text, text, boolean), public.my_state(), public.rob(int),
  public.order_item(int), public.pay_bail(), public.leaderboard() to authenticated;
