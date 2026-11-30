-- A workshop upgrade can be finished at once for رصيد, dearer for the higher level: 5 a remaining game day to level 2,
-- 8 to level 3 (owner, 2026-12-01). A winner's free finishes work here too. It buys time, not output.
create function private.ws_finish_price(p public.player_workshops) returns int language sql stable set search_path = '' as $$
  select case when p.next_at > now() then ceil(extract(epoch from p.next_at - now()) / 21600)::int * case when p.level + 1 >= 3 then 8 else 5 end end $$;
create function public.finish_workshop(p_id int) returns json language plpgsql security definer set search_path = '' as $$
declare s public.player_state; p public.player_workshops; price int; b int;
begin
  s := private.sync_state();
  perform private.assert_free(s);
  select * into p from public.player_workshops where player_id = s.player_id and workshop_id = p_id and round_no = s.round_no for update;
  if not found or p.next_at is null or p.next_at <= now() then raise exception 'مفيش تطوير شغال في الورشة دي.'; end if;
  price := private.ws_finish_price(p);
  if private.use_perk(s.player_id, 'finish') then price := 0; end if;
  b := private.wallet_move(s.player_id, -price, 'finish_upgrade');
  update public.player_workshops set next_at = now() where player_id = s.player_id and workshop_id = p_id and round_no = s.round_no;
  update public.player_state set fame = fame where player_id = s.player_id returning * into s;
  return json_build_object('price', price, 'balance', b, 'state', row_to_json(s));
end $$;
do $p$
declare def text := pg_get_functiondef('public.workshop_board()'::regprocedure); old text := '''upgrade_cost'', (w.price * 6 / 10),';
begin
  if position(old in def) = 0 then raise exception 'workshop_board is not the expected version'; end if;
  execute replace(def, old, old || ' ''finish_price'', case when p.player_id is not null then private.ws_finish_price(p) end,');
end $p$;
revoke execute on function private.ws_finish_price(public.player_workshops) from public, anon, authenticated;
revoke execute on function public.finish_workshop(int) from public, anon;
grant execute on function public.finish_workshop(int) to authenticated;
