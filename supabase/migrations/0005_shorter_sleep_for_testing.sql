-- Overeating sleep is 5 minutes while testing (was 30). Same function as 0002 otherwise.
create or replace function public.order_item(p_item int) returns public.player_state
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
  if s.fullness >= 100 then s.asleep_until := now() + interval '5 minutes'; end if;

  update public.player_state set cash = s.cash, energy = s.energy, coupons = s.coupons, coupons_at = s.coupons_at,
    fullness = s.fullness, fullness_at = s.fullness_at, asleep_until = s.asleep_until where player_id = s.player_id;
  insert into public.money_log (player_id, reason, amount, balance) values (s.player_id, 'order:' || m.id, -m.price, s.cash);
  return s;
end $$;
