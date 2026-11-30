-- Buy as much as your money allows (owner, 2026-11-30): the store has no limit any more, and in its place a ship
-- takes at most 500,000$ x level from one player. The rest stays for the next ship or the dealer. The store's
-- expansions are given back (money, and the رصيد spent finishing them). Numbers are provisional.

create or replace function private.store_room(uid uuid, lvl int, r int) returns int
language sql immutable set search_path = '' as $$ select 2000000000 $$;

create table public.ship_sales (
  player_id uuid not null references public.profiles(id) on delete cascade,
  round_no int not null, day int not null, value bigint not null, primary key (player_id, round_no, day));
alter table public.ship_sales enable row level security;
revoke all on public.ship_sales from anon, authenticated;

create or replace function public.sell_goods(p_good int) returns json
language plpgsql security definer set search_path = '' as $$
declare s public.player_state; d int; pg public.player_goods; unit int; total bigint; n int; docked boolean; room bigint; cost bigint;
begin
  s := private.sync_state();
  perform private.assert_free(s);
  select day into d from private.game_day(s.round_no);
  select * into pg from public.player_goods where player_id = s.player_id and good_id = p_good for update;
  if not found or pg.qty = 0 then raise exception 'مفيش بضاعة من دي في المخزن.'; end if;
  if pg.bought_day >= d then raise exception 'استنى يوم اللعبة الجاي: السعر لسه متغيرش من ساعة ما اشتريت.'; end if;
  docked := coalesce(private.ship_good(s.round_no, d) = p_good, false);
  unit := round(private.price_of(s.round_no, d, p_good) * case when docked then 1.6 else 0.95 end * (private.perk(s.player_id)).sell_mult);
  n := pg.qty;
  if docked then
    room := 500000::bigint * s.level - coalesce((select value from public.ship_sales where player_id = s.player_id and round_no = s.round_no and day = d), 0);
    n := least(pg.qty::bigint, greatest(0, room) / unit)::int;
    if n < 1 then raise exception 'المركب خد منك كفايته. الباقي للمركب الجاي.'; end if;
  end if;
  total := unit::bigint * n;
  cost := round(pg.paid::numeric * n / pg.qty);
  s.cash := s.cash + total;
  update public.player_goods set qty = qty - n, paid = paid - cost where player_id = s.player_id and good_id = p_good;
  if docked then
    insert into public.ship_sales (player_id, round_no, day, value) values (s.player_id, s.round_no, d, total)
      on conflict (player_id, round_no, day) do update set value = public.ship_sales.value + total;
  end if;
  update public.player_state set cash = s.cash where player_id = s.player_id returning * into s;
  insert into public.money_log (player_id, reason, amount, balance) values (s.player_id, 'sell_goods:' || p_good || 'x' || n, total, s.cash);
  return json_build_object('amount', total, 'qty', n, 'left', pg.qty - n, 'profit', total - cost, 'state', row_to_json(s));
end $$;

do $p$
declare
  def text;
  edits text[][] := array[
    ['public.buy_goods(integer,integer)', 'p_qty > 100000', 'p_qty > 100000000'],
    -- what the docked ship still takes from me today, for the screens
    ['public.harbor()', '''tip_price'',', '''cap'', 500000::bigint * s.level, ''left'', greatest(0, 500000::bigint * s.level
      - coalesce((select v.value from public.ship_sales v where v.player_id = s.player_id and v.round_no = s.round_no and v.day = today), 0)),
    ''tip_price'','],
    ['public.start_upgrade(integer)', 's := private.sync_state();', 'if p_item = 0 then raise exception ''المخزن بقى من غير حد، مش محتاج توسيع.''; end if;
  s := private.sync_state();']
  ];
begin
  for i in 1 .. array_length(edits, 1) loop
    def := replace(pg_get_functiondef(edits[i][1]::regprocedure), E'\r\n', E'\n');
    if position(edits[i][2] in def) = 0 then raise exception '% is not the expected version (%)', edits[i][1], edits[i][2]; end if;
    execute replace(def, edits[i][2], replace(edits[i][3], E'\r\n', E'\n'));
  end loop;
end $p$;

do $r$
declare x record; b bigint; credits int;
begin
  for x in select m.player_id, -sum(m.amount) as paid from public.money_log m where m.reason = 'upgrade:0' group by m.player_id loop
    update public.player_state set cash = cash + x.paid where player_id = x.player_id returning cash into b;
    insert into public.money_log (player_id, reason, amount, balance) values (x.player_id, 'store_refund', x.paid, b);
    -- the رصيد paid to finish a store expansion: within two minutes of starting it
    select coalesce(-sum(w.amount), 0)::int into credits from public.wallet_log w where w.player_id = x.player_id and w.reason = 'finish_upgrade'
      and exists (select 1 from public.money_log m where m.player_id = w.player_id and m.reason = 'upgrade:0'
        and w.at between m.created_at and m.created_at + interval '2 minutes');
    if credits > 0 then perform private.wallet_move(x.player_id, credits, 'store_refund'); end if;
  end loop;
  delete from public.player_upgrades where item = 0;
end $r$;
