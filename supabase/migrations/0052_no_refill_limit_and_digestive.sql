-- The game should not stop dead while the player has coupons (owner, 2026-11-30): the full refill loses its
-- twice-in-a-game-day limit (coupons and its price still hold it), fullness drains twice as fast, and the clinic
-- sells a digestive that takes 50 off for 500 x level. Numbers are provisional.

do $p$
declare
  def text;
  edits text[][] := array[
    ['private.sync_state()', '(epoch from t - s.fullness_at) / 120)', '(epoch from t - s.fullness_at) / 60)'],
    ['private.sync_state()', 'n * interval ''120 seconds''', 'n * interval ''60 seconds'''],
    ['public.full_refill()', 'if private.refills_left(s.player_id, s.round_no) < 1 then', 'if false then']
  ];
begin
  for i in 1 .. array_length(edits, 1) loop
    def := pg_get_functiondef(edits[i][1]::regprocedure);
    if position(edits[i][2] in def) = 0 then raise exception '% is not the expected version (%)', edits[i][1], edits[i][2]; end if;
    execute replace(def, edits[i][2], edits[i][3]);
  end loop;
  -- take the now empty check out altogether
  def := pg_get_functiondef('public.full_refill()'::regprocedure);
  execute regexp_replace(def, 'if false then.*?end if;\s*', '');
end $p$;

create or replace function public.refill_info() returns json
language sql stable security definer set search_path = '' as $$
  select json_build_object('price', private.refill_price(s.level)) from public.player_state s where s.player_id = auth.uid()
$$;
drop function private.refills_left(uuid, int);

create function public.take_digestive() returns public.player_state
language plpgsql security definer set search_path = '' as $$
declare s public.player_state; cost bigint;
begin
  s := private.sync_state();
  perform private.assert_free(s);
  if s.fullness < 1 then raise exception 'بطنك فاضية، مش محتاج مهضّم.'; end if;
  cost := 500 * s.level;
  if s.cash < cost then raise exception 'فلوسك مش كفاية.'; end if;
  update public.player_state set cash = s.cash - cost, fullness = greatest(0, s.fullness - 50) where player_id = s.player_id returning * into s;
  insert into public.money_log (player_id, reason, amount, balance) values (s.player_id, 'digestive', -cost, s.cash);
  return s;
end $$;
revoke execute on function public.take_digestive() from public, anon;
grant execute on function public.take_digestive() to authenticated;
