-- Upgrades that take time (owner, 2026-11-30). Numbers are provisional.
--   projects: 6 stages for each kind of project, +25% of its income each. Cost: a quarter of the unit price x units owned
--   warehouse: 5 expansions, +100 places each
--   stage n takes n game days (6 real hours each). One upgrade at a time per player; income goes on meanwhile.
--   "finish now": 5 رصيد for every game day left. All of it resets with the round.

-- item 0 is the warehouse, otherwise the project's id. A stage counts the moment done_at passes
create table public.player_upgrades (
  player_id uuid not null references public.profiles (id) on delete cascade,
  item int not null,
  round_no int not null references public.rounds (no),
  level int not null default 0,
  done_at timestamptz,
  primary key (player_id, item, round_no)
);
alter table public.player_upgrades enable row level security;
revoke all on public.player_upgrades from anon, authenticated;

create function private.upgrade_level(uid uuid, p_item int, r int) returns int
language sql security definer stable set search_path = '' as $$
  select coalesce((select level + case when done_at <= now() then 1 else 0 end
    from public.player_upgrades where player_id = uid and item = p_item and round_no = r), 0)
$$;
create function private.store_room(uid uuid, lvl int, r int) returns int
language sql security definer stable set search_path = '' as $$
  select private.store_size(lvl) + 100 * private.upgrade_level(uid, 0, r)
$$;

create function private.upgrade_cost(uid uuid, p_item int, p_next int) returns bigint
language sql security definer stable set search_path = '' as $$
  select case when p_item = 0 then (array[25000, 75000, 200000, 500000, 1200000])[p_next]::bigint
    else (select round(p.price * 0.25 * x.qty)::bigint from public.projects p
      join public.player_projects x on x.project_id = p.id and x.player_id = uid where p.id = p_item and x.qty > 0) end
$$;

create function public.my_upgrades() returns json
language plpgsql security definer stable set search_path = '' as $$
declare s public.player_state;
begin
  select * into s from public.player_state where player_id = auth.uid();
  if not found then raise exception 'سجّل دخولك الأول.'; end if;
  return (select coalesce(json_agg(json_build_object('item', item, 'level', private.upgrade_level(player_id, item, round_no),
      'done_at', case when done_at > now() then done_at end,
      'finish_price', case when done_at > now() then 5 * ceil(extract(epoch from done_at - now()) / 21600)::int end)), '[]')
    from public.player_upgrades where player_id = s.player_id and round_no = s.round_no);
end $$;

create function public.start_upgrade(p_item int) returns public.player_state
language plpgsql security definer set search_path = '' as $$
declare s public.player_state; nxt int; top int; cost bigint;
begin
  s := private.sync_state();
  perform private.assert_free(s);
  if p_item is null or (p_item <> 0 and not exists (select 1 from public.projects where id = p_item)) then
    raise exception 'مفيش حاجة تتطوّر هنا.';
  end if;
  if exists (select 1 from public.player_upgrades where player_id = s.player_id and round_no = s.round_no and done_at > now()) then
    raise exception 'عندك تطوير شغال. استنى لما يخلص.';
  end if;
  top := case when p_item = 0 then 5 else 6 end;
  nxt := private.upgrade_level(s.player_id, p_item, s.round_no) + 1;
  if nxt > top then raise exception 'وصلت لآخر تطوير.'; end if;
  cost := private.upgrade_cost(s.player_id, p_item, nxt);
  if cost is null then raise exception 'اشتري المشروع ده الأول.'; end if;
  if s.cash < cost then raise exception 'فلوسك مش كفاية.'; end if;
  s.cash := s.cash - cost;
  -- money put into projects counts as respect, like buying them
  if p_item <> 0 then s.respect := s.respect + (cost / 2000)::int; end if;
  s.level := greatest(s.level, (select max(l.level) from public.levels l where s.respect >= l.respect));
  s.max_coupons := 300 + (s.level - 1) * 20;
  insert into public.player_upgrades (player_id, item, round_no, level, done_at)
    values (s.player_id, p_item, s.round_no, nxt - 1, now() + nxt * interval '6 hours')
    on conflict (player_id, item, round_no) do update set level = nxt - 1, done_at = excluded.done_at;
  update public.player_state set cash = s.cash, respect = s.respect, level = s.level, max_coupons = s.max_coupons where player_id = s.player_id;
  insert into public.money_log (player_id, reason, amount, balance) values (s.player_id, 'upgrade:' || p_item, -cost, s.cash);
  return s;
end $$;

create function public.finish_upgrade() returns json
language plpgsql security definer set search_path = '' as $$
declare s public.player_state; u public.player_upgrades; price int; b int;
begin
  s := private.sync_state();
  if exists (select 1 from public.rounds x where x.no = s.round_no and now() >= x.ends_at) then
    raise exception 'الجولة خلصت. استنى الجولة الجاية.';
  end if;
  select * into u from public.player_upgrades where player_id = s.player_id and round_no = s.round_no and done_at > now() for update;
  if not found then raise exception 'مفيش تطوير شغال.'; end if;
  price := 5 * ceil(extract(epoch from u.done_at - now()) / 21600)::int;
  b := private.wallet_move(s.player_id, -price, 'finish_upgrade');
  update public.player_upgrades set done_at = now() where player_id = u.player_id and item = u.item and round_no = u.round_no;
  return json_build_object('price', price, 'balance', b, 'state', row_to_json(s));
end $$;

-- ---------- the four commands that now look at the stages ----------
create or replace function public.buy_project(p_id int) returns public.player_state
language plpgsql security definer set search_path = '' as $$
declare s public.player_state; p public.projects; n int; cost bigint; d int; stage int;
begin
  s := private.sync_state();
  perform private.assert_free(s);
  select * into p from public.projects where id = p_id;
  if not found then raise exception 'المشروع ده مش موجود.'; end if;
  if s.level < p.min_level then raise exception 'المشروع ده بيتفتح في مستوى %.', p.min_level; end if;
  select coalesce(sum(qty), 0) into n from public.player_projects where player_id = s.player_id and project_id = p.id;
  if n >= 10 then raise exception 'وصلت لأقصى عدد من المشروع ده (10).'; end if;
  -- a new unit costs as much more as its stages give, counting one still being built
  select coalesce((select level + case when done_at is null then 0 else 1 end from public.player_upgrades
    where player_id = s.player_id and item = p.id and round_no = s.round_no), 0) into stage;
  cost := round(p.price * power(1.15, n) * (1 + 0.25 * stage));
  if s.cash < cost then raise exception 'فلوسك مش كفاية.'; end if;
  if not exists (select 1 from public.player_projects where player_id = s.player_id) then
    select day into d from private.game_day(s.round_no);
    s.income_day := d;
  end if;
  s.cash := s.cash - cost;
  s.respect := s.respect + (cost / 2000)::int;
  insert into public.player_projects (player_id, project_id, qty) values (s.player_id, p.id, 1)
    on conflict (player_id, project_id) do update set qty = public.player_projects.qty + 1;
  s.level := greatest(s.level, (select max(l.level) from public.levels l where s.respect >= l.respect));
  s.max_coupons := 300 + (s.level - 1) * 20;
  update public.player_state set cash = s.cash, income_day = s.income_day, respect = s.respect, level = s.level, max_coupons = s.max_coupons where player_id = s.player_id;
  insert into public.money_log (player_id, reason, amount, balance) values (s.player_id, 'project:' || p.id, -cost, s.cash);
  return s;
end $$;

create or replace function public.collect_projects() returns json
language plpgsql security definer set search_path = '' as $$
declare s public.player_state; d int; days int; daily numeric; total bigint;
begin
  s := private.sync_state();
  perform private.assert_free(s);
  select day into d from private.game_day(s.round_no);
  select coalesce(sum(p.income * pp.qty * (1 + 0.25 * private.upgrade_level(s.player_id, p.id, s.round_no))), 0) into daily
    from public.player_projects pp join public.projects p on p.id = pp.project_id where pp.player_id = s.player_id;
  days := least(4, d - s.income_day);
  total := round(daily * greatest(days, 0) * (private.perk(s.player_id)).income_mult);
  if total <= 0 then raise exception 'مفيش دخل لسه. استنى يوم اللعبة الجاي.'; end if;
  s.cash := s.cash + total;
  s.income_day := d;
  update public.player_state set cash = s.cash, income_day = d where player_id = s.player_id;
  insert into public.money_log (player_id, reason, amount, balance) values (s.player_id, 'income', total, s.cash);
  return json_build_object('amount', total, 'days', days, 'state', row_to_json(s));
end $$;

create or replace function public.buy_goods(p_good int, p_qty int) returns public.player_state
language plpgsql security definer set search_path = '' as $$
declare s public.player_state; d int; cost bigint; used int;
begin
  s := private.sync_state();
  perform private.assert_free(s);
  if p_qty is null or p_qty < 1 or p_qty > 100000 or not exists (select 1 from public.goods where id = p_good) then raise exception 'الكمية غلط.'; end if;
  select day into d from private.game_day(s.round_no);
  select coalesce(sum(qty), 0) into used from public.player_goods where player_id = s.player_id;
  if used + p_qty > private.store_room(s.player_id, s.level, s.round_no) then raise exception 'المخزن مش هيكفي. وسّعه أو بيع حاجة.'; end if;
  cost := private.price_of(s.round_no, d, p_good)::bigint * p_qty;
  if s.cash < cost then raise exception 'فلوسك مش كفاية.'; end if;
  s.cash := s.cash - cost;
  insert into public.player_goods (player_id, good_id, qty, paid, bought_day) values (s.player_id, p_good, p_qty, cost, d)
    on conflict (player_id, good_id) do update set qty = public.player_goods.qty + p_qty, paid = public.player_goods.paid + cost, bought_day = d;
  update public.player_state set cash = s.cash where player_id = s.player_id;
  insert into public.money_log (player_id, reason, amount, balance) values (s.player_id, 'buy_goods:' || p_good || 'x' || p_qty, -cost, s.cash);
  return s;
end $$;

create or replace function public.market()
returns table (good_id int, price int, sell int, ship boolean, qty int, paid bigint, can_sell boolean, room int)
language sql security definer stable set search_path = '' as $$
  select g.id, private.price_of(s.round_no, d.day, g.id),
    round(private.price_of(s.round_no, d.day, g.id) * case when private.ship_good(s.round_no, d.day) = g.id then 1.6 else 0.95 end * (private.perk(s.player_id)).sell_mult)::int,
    private.ship_good(s.round_no, d.day) is not distinct from g.id,
    coalesce(pg.qty, 0), coalesce(pg.paid, 0), coalesce(pg.qty, 0) > 0 and pg.bought_day < d.day,
    private.store_room(s.player_id, s.level, s.round_no) - (select coalesce(sum(x.qty), 0)::int from public.player_goods x where x.player_id = s.player_id)
  from public.player_state s
  cross join lateral private.game_day(s.round_no) d
  cross join public.goods g
  left join public.player_goods pg on pg.player_id = s.player_id and pg.good_id = g.id
  where s.player_id = auth.uid()
  order by g.id
$$;

-- starting over clears the stages too
create function private.clear_upgrades() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.player_upgrades where player_id = old.player_id;
  return old;
end $$;
create trigger state_clears_upgrades before delete on public.player_state for each row execute function private.clear_upgrades();

revoke execute on function private.upgrade_level(uuid, int, int), private.store_room(uuid, int, int),
  private.upgrade_cost(uuid, int, int), private.clear_upgrades() from public, anon, authenticated;
revoke execute on function public.my_upgrades(), public.start_upgrade(int), public.finish_upgrade() from public, anon;
grant execute on function public.my_upgrades(), public.start_upgrade(int), public.finish_upgrade() to authenticated;
