-- Two energy limits (owner, 2026-11-29):
--   normal limit 100: time, the cafe and the restaurant fill up to here only
--   tank 1000: only "full refill" on the robbery page reaches it, for game money ($20 a point) and coupons (1 per 100 points)
-- Energy above the normal limit stays until it is spent; time adds nothing while above it (sync_state already keeps it).
-- Also: "fill me up" in the cafe and restaurant, and many robberies in one call so "use all energy" stays quick with 1000.

alter table public.player_state alter column max_energy set default 100;
update public.player_state set max_energy = 100 where max_energy < 100;
alter table public.player_state add column tank_energy int not null default 1000;

-- the full refill from the robbery page. Fills as far as the coupons and cash allow
create function public.full_refill() returns json
language plpgsql security definer set search_path = '' as $$
declare s public.player_state; fill int; cost bigint; used int;
begin
  s := private.sync_state();
  perform private.assert_free(s);
  if s.energy >= s.tank_energy then raise exception 'طاقتك على الآخر.'; end if;
  if s.coupons < 1 then raise exception 'محتاج كوبون على الأقل (كوبون لكل 100 طاقة).'; end if;
  fill := least(s.tank_energy - s.energy, s.coupons * 100, (s.cash / 20)::int);
  if fill < 1 then raise exception 'فلوسك مش كفاية للشحن.'; end if;
  used := ceil(fill / 100.0);
  cost := fill * 20;

  if s.coupons >= s.max_coupons then s.coupons_at := now(); end if;
  s.coupons := s.coupons - used;
  s.cash := s.cash - cost;
  s.energy := s.energy + fill;
  update public.player_state set energy = s.energy, coupons = s.coupons, coupons_at = s.coupons_at, cash = s.cash
    where player_id = s.player_id;
  insert into public.money_log (player_id, reason, amount, balance) values (s.player_id, 'full_refill', -cost, s.cash);
  return json_build_object('energy', fill, 'cost', cost, 'coupons', used, 'state', row_to_json(s));
end $$;

-- the same item again and again until the normal limit, never far enough to fall asleep
create function public.fill_up(p_item int) returns json
language plpgsql security definer set search_path = '' as $$
declare s public.player_state; m public.menu_items; n int := 0; spent bigint := 0;
begin
  s := private.sync_state();
  perform private.assert_free(s);
  select * into m from public.menu_items where id = p_item;
  if not found then raise exception 'الصنف ده مش في المنيو.'; end if;
  if s.energy >= s.max_energy then raise exception 'طاقتك مليانة.'; end if;

  if s.fullness = 0 then s.fullness_at := now(); end if;
  while s.energy < s.max_energy and s.cash >= m.price and s.fullness + m.fill < 100
    and (m.venue <> 'cafe' or s.coupons >= 1) loop
    if m.venue = 'cafe' then
      if s.coupons >= s.max_coupons then s.coupons_at := now(); end if;
      s.coupons := s.coupons - 1;
    end if;
    s.cash := s.cash - m.price;
    s.energy := least(s.max_energy, s.energy + m.energy);
    s.fullness := s.fullness + m.fill;
    spent := spent + m.price;
    n := n + 1;
  end loop;

  if n = 0 then
    if s.fullness + m.fill >= 100 then raise exception 'الشبع عالي: الصنف ده هينيّمك. استنى شوية أو اختار حاجة أخف.'; end if;
    if s.cash < m.price then raise exception 'فلوسك مش كفاية.'; end if;
    raise exception 'خلصت كوبوناتك.';
  end if;

  update public.player_state set cash = s.cash, energy = s.energy, coupons = s.coupons, coupons_at = s.coupons_at,
    fullness = s.fullness, fullness_at = s.fullness_at where player_id = s.player_id;
  insert into public.money_log (player_id, reason, amount, balance) values (s.player_id, 'fill_up:' || m.id || 'x' || n, -spent, s.cash);
  return json_build_object('times', n, 'cost', spent, 'state', row_to_json(s));
end $$;

-- up to p_times robberies in one call; stops at jail or when the energy runs out. Each one is a normal rob()
create function public.rob_many(p_operation int, p_times int) returns json
language plpgsql security definer set search_path = '' as $$
declare r json; o public.operations; times int := 0; wins int := 0; reward bigint := 0; arm int := 0; brain int := 0;
  jail int := 0; chance int; s json;
begin
  select * into o from public.operations where id = p_operation;
  if not found then raise exception 'العملية دي مش موجودة.'; end if;
  if p_times is null or p_times < 1 then raise exception 'عدد المرات غلط.'; end if;
  loop
    r := public.rob(p_operation);
    times := times + 1;
    chance := (r->>'chance')::int;
    s := r->'state';
    if (r->>'success')::boolean then
      wins := wins + 1;
      reward := reward + (r->>'reward')::bigint;
      if r->>'skill' = 'arm' then arm := arm + 1; else brain := brain + 1; end if;
    end if;
    jail := (r->>'jail_minutes')::int;
    exit when times >= least(p_times, 400) or jail > 0 or (s->>'energy')::int < o.energy;
  end loop;
  return json_build_object('times', times, 'wins', wins, 'reward', reward, 'arm', arm, 'brain', brain,
    'jail_minutes', jail, 'chance', chance, 'state', s);
end $$;

revoke execute on function public.full_refill(), public.fill_up(int), public.rob_many(int, int) from public, anon;
grant execute on function public.full_refill(), public.fill_up(int), public.rob_many(int, int) to authenticated;
