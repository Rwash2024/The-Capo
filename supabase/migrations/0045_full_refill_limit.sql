-- The full refill is no longer nearly free and endless (owner, 2026-11-30): twice in a game day, and a point of
-- energy costs the biggest pay of the player's level, about a third of what that energy earns. Coupons as before.
-- Numbers are provisional.

create function private.refill_price(p_level int) returns int
language sql stable security definer set search_path = '' as $$
  select max(pay) from public.operations where not special and min_level <= p_level
$$;

create function private.refills_left(p_player uuid, p_round int) returns int
language sql stable security definer set search_path = '' as $$
  select greatest(0, 2 - count(*))::int from public.money_log
  where player_id = p_player and reason = 'full_refill' and created_at >= (private.game_day(p_round)).starts
$$;

create function public.refill_info() returns json
language sql stable security definer set search_path = '' as $$
  select json_build_object('price', private.refill_price(s.level), 'left', private.refills_left(s.player_id, s.round_no))
  from public.player_state s where s.player_id = auth.uid()
$$;

create or replace function public.full_refill() returns json
language plpgsql security definer set search_path = '' as $$
declare s public.player_state; fill int; price int; cost bigint; used int;
begin
  s := private.sync_state();
  perform private.assert_free(s);
  if s.energy >= s.tank_energy then raise exception 'طاقتك على الآخر.'; end if;
  if private.refills_left(s.player_id, s.round_no) < 1 then
    raise exception 'الشحن الكامل مرتين بس في يوم اللعبة. استنى اليوم الجاي.';
  end if;
  if s.coupons < 1 then raise exception 'محتاج كوبون على الأقل (كوبون لكل 100 طاقة).'; end if;
  price := private.refill_price(s.level);
  fill := least(s.tank_energy - s.energy, s.coupons * 100, s.cash / price)::int;
  if fill < 1 then raise exception 'فلوسك مش كفاية للشحن.'; end if;
  used := ceil(fill / 100.0);
  cost := fill::bigint * price;

  if s.coupons >= s.max_coupons then s.coupons_at := now(); end if;
  s.coupons := s.coupons - used;
  s.cash := s.cash - cost;
  s.energy := s.energy + fill;
  update public.player_state set energy = s.energy, coupons = s.coupons, coupons_at = s.coupons_at, cash = s.cash
    where player_id = s.player_id;
  insert into public.money_log (player_id, reason, amount, balance) values (s.player_id, 'full_refill', -cost, s.cash);
  select * into s from public.player_state where player_id = s.player_id;
  return json_build_object('energy', fill, 'cost', cost, 'coupons', used, 'state', row_to_json(s));
end $$;

revoke execute on function private.refill_price(int), private.refills_left(uuid, int) from public, anon, authenticated;
revoke execute on function public.refill_info() from public, anon;
grant execute on function public.refill_info() to authenticated;
