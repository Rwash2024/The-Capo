-- Workshops (owner, 2026-12-01): each makes one of our goods by itself, up to 8 game days, then it stops until
-- collected. Collecting pays the running cost and puts the goods in the store. They wear 1% a game day (never under
-- 50%) until repaired, and have three levels (+50% each). What was spent counts in respect like projects.
-- No production boost for رصيد: money must not buy strength. Numbers are provisional.

create table public.workshops (
  id int primary key, name text not null, good_id int not null references public.goods(id),
  min_level int not null, price bigint not null, per_day int not null, run_cost bigint not null);
insert into public.workshops
  select v.id, v.name, g.id, v.lvl, v.price, v.per_day, v.run_cost
  from (values (1, 'معمل العطور', 1, 3, 250000, 100, 8000), (2, 'ورشة قطع الغيار', 2, 5, 800000, 180, 25000),
    (3, 'ورشة الموبايلات', 3, 7, 2500000, 310, 75000), (4, 'مصنع الأجهزة', 4, 9, 7000000, 500, 220000))
    as v (id, name, nth, lvl, price, per_day, run_cost)
  join (select id, row_number() over (order by id) as nth from public.goods) g on g.nth = v.nth;
alter table public.workshops enable row level security;
create policy workshops_read on public.workshops for select to authenticated using (true);
revoke all on public.workshops from anon;

create table public.player_workshops (
  player_id uuid not null references public.profiles(id) on delete cascade,
  workshop_id int not null references public.workshops(id), round_no int not null,
  level int not null default 1, next_at timestamptz,   -- an upgrade on its way finishes at next_at
  collected_at timestamptz not null default now(), repaired_at timestamptz not null default now(),
  primary key (player_id, workshop_id, round_no));
alter table public.player_workshops enable row level security;
revoke all on public.player_workshops from anon, authenticated;

create function private.ws_level(w public.player_workshops) returns int
language sql stable set search_path = '' as $$
  select w.level + case when w.next_at is not null and w.next_at <= now() then 1 else 0 end $$;
create function private.ws_health(w public.player_workshops) returns int
language sql stable set search_path = '' as $$
  select greatest(50, 100 - floor(extract(epoch from now() - w.repaired_at) / 21600))::int $$;
-- game days of work waiting to be collected, at most eight
create function private.ws_days(w public.player_workshops) returns numeric
language sql stable set search_path = '' as $$
  select least(8, greatest(0, extract(epoch from now() - w.collected_at) / 21600))::numeric $$;

create function public.workshop_board() returns json
language plpgsql security definer set search_path = '' as $$
declare s public.player_state;
begin
  select * into s from public.player_state where player_id = auth.uid();
  if not found then raise exception 'سجّل دخولك الأول.'; end if;
  return (select coalesce(json_agg(json_build_object('id', w.id, 'name', w.name, 'good_id', w.good_id, 'min_level', w.min_level,
      'price', w.price, 'per_day', w.per_day, 'run_cost', w.run_cost, 'owned', p.player_id is not null,
      'level', case when p.player_id is not null then private.ws_level(p) end,
      'health', case when p.player_id is not null then private.ws_health(p) end,
      'since', p.collected_at, 'next_at', case when p.next_at > now() then p.next_at end,
      'upgrade_cost', (w.price * 6 / 10),
      'repair_cost', case when p.player_id is not null then ceil(w.price * 0.2 * (100 - private.ws_health(p)) / 100.0) end)
    order by w.id), '[]')
    from public.workshops w left join public.player_workshops p
      on p.workshop_id = w.id and p.player_id = s.player_id and p.round_no = s.round_no);
end $$;

create function public.buy_workshop(p_id int) returns public.player_state
language plpgsql security definer set search_path = '' as $$
declare s public.player_state; w public.workshops;
begin
  s := private.sync_state();
  perform private.assert_free(s);
  select * into w from public.workshops where id = p_id;
  if not found then raise exception 'الورشة دي مش موجودة.'; end if;
  if s.level < w.min_level then raise exception 'الورشة دي بتتفتح في مستوى %.', w.min_level; end if;
  if s.cash < w.price then raise exception 'فلوسك مش كفاية.'; end if;
  insert into public.player_workshops (player_id, workshop_id, round_no) values (s.player_id, w.id, s.round_no) on conflict do nothing;
  if not found then raise exception 'الورشة دي بتاعتك أصلًا.'; end if;
  insert into public.money_log (player_id, reason, amount, balance) values (s.player_id, 'workshop', -w.price, s.cash - w.price);
  update public.player_state set cash = s.cash - w.price where player_id = s.player_id returning * into s;
  return s;
end $$;

create function public.collect_workshop(p_id int) returns json
language plpgsql security definer set search_path = '' as $$
declare s public.player_state; w public.workshops; p public.player_workshops; days numeric; units int; cost bigint; d int; lvl int;
begin
  s := private.sync_state();
  perform private.assert_free(s);
  select * into p from public.player_workshops where player_id = s.player_id and workshop_id = p_id and round_no = s.round_no for update;
  if not found then raise exception 'الورشة دي مش بتاعتك.'; end if;
  select * into w from public.workshops where id = p_id;
  lvl := private.ws_level(p);
  days := private.ws_days(p);
  units := floor(days * w.per_day * (1 + 0.5 * (lvl - 1)) * private.ws_health(p) / 100.0);
  if units < 1 then raise exception 'لسه مفيش إنتاج تجمعه.'; end if;
  cost := ceil(days * w.run_cost);
  if s.cash < cost then raise exception 'فلوسك مش كفاية لتكلفة التشغيل (%$).', cost; end if;
  select day into d from private.game_day(s.round_no);
  insert into public.player_goods (player_id, good_id, qty, paid, bought_day) values (s.player_id, w.good_id, units, cost, d)
    on conflict (player_id, good_id) do update set qty = public.player_goods.qty + units, paid = public.player_goods.paid + cost, bought_day = d;
  update public.player_workshops set collected_at = now(), level = lvl, next_at = case when next_at <= now() then null else next_at end
    where player_id = s.player_id and workshop_id = p_id and round_no = s.round_no;
  insert into public.money_log (player_id, reason, amount, balance) values (s.player_id, 'workshop_run', -cost, s.cash - cost);
  update public.player_state set cash = s.cash - cost where player_id = s.player_id returning * into s;
  return json_build_object('units', units, 'cost', cost, 'good_id', w.good_id, 'state', row_to_json(s));
end $$;

create function public.repair_workshop(p_id int) returns public.player_state
language plpgsql security definer set search_path = '' as $$
declare s public.player_state; w public.workshops; p public.player_workshops; cost bigint;
begin
  s := private.sync_state();
  perform private.assert_free(s);
  select * into p from public.player_workshops where player_id = s.player_id and workshop_id = p_id and round_no = s.round_no for update;
  if not found then raise exception 'الورشة دي مش بتاعتك.'; end if;
  select * into w from public.workshops where id = p_id;
  cost := ceil(w.price * 0.2 * (100 - private.ws_health(p)) / 100.0);
  if cost < 1 then raise exception 'الورشة سليمة.'; end if;
  if s.cash < cost then raise exception 'فلوسك مش كفاية.'; end if;
  update public.player_workshops set repaired_at = now() where player_id = s.player_id and workshop_id = p_id and round_no = s.round_no;
  insert into public.money_log (player_id, reason, amount, balance) values (s.player_id, 'workshop_repair', -cost, s.cash - cost);
  update public.player_state set cash = s.cash - cost where player_id = s.player_id returning * into s;
  return s;
end $$;

create function public.upgrade_workshop(p_id int) returns public.player_state
language plpgsql security definer set search_path = '' as $$
declare s public.player_state; w public.workshops; p public.player_workshops; cost bigint; lvl int;
begin
  s := private.sync_state();
  perform private.assert_free(s);
  select * into p from public.player_workshops where player_id = s.player_id and workshop_id = p_id and round_no = s.round_no for update;
  if not found then raise exception 'الورشة دي مش بتاعتك.'; end if;
  if p.next_at > now() then raise exception 'التطوير شغال. استنى لما يخلص.'; end if;
  lvl := private.ws_level(p);
  if lvl >= 3 then raise exception 'وصلت لآخر مستوى.'; end if;
  select * into w from public.workshops where id = p_id;
  cost := w.price * 6 / 10;
  if s.cash < cost then raise exception 'فلوسك مش كفاية.'; end if;
  update public.player_workshops set level = lvl, next_at = now() + (lvl + 1) * interval '6 hours'
    where player_id = s.player_id and workshop_id = p_id and round_no = s.round_no;
  insert into public.money_log (player_id, reason, amount, balance) values (s.player_id, 'workshop_up', -cost, s.cash - cost);
  update public.player_state set cash = s.cash - cost where player_id = s.player_id returning * into s;
  return s;
end $$;

do $p$
declare
  def text;
  edits text[][] := array[
    ['private.respect_of(public.player_state)', '+ private.breaks(s.player_id, s.round_no)::bigint * 1000',
      '+ coalesce((select sum(w.price * (1 + 0.6 * (private.ws_level(p) - 1))) from public.player_workshops p join public.workshops w on w.id = p.workshop_id
        where p.player_id = s.player_id and p.round_no = s.round_no), 0)::bigint / 20
    + private.breaks(s.player_id, s.round_no)::bigint * 1000'],
    ['public.reset_account()', 'delete from public.player_goods where player_id = uid;', 'delete from public.player_goods where player_id = uid;
  delete from public.player_workshops where player_id = uid;']
  ];
begin
  for i in 1 .. array_length(edits, 1) loop
    def := replace(pg_get_functiondef(edits[i][1]::regprocedure), E'\r\n', E'\n');
    if position(edits[i][2] in def) = 0 then raise exception '% is not the expected version (%)', edits[i][1], edits[i][2]; end if;
    execute replace(def, edits[i][2], replace(edits[i][3], E'\r\n', E'\n'));
  end loop;
end $p$;

revoke execute on function private.ws_level(public.player_workshops), private.ws_health(public.player_workshops),
  private.ws_days(public.player_workshops) from public, anon, authenticated;
revoke execute on function public.workshop_board(), public.buy_workshop(int), public.collect_workshop(int),
  public.repair_workshop(int), public.upgrade_workshop(int) from public, anon;
grant execute on function public.workshop_board(), public.buy_workshop(int), public.collect_workshop(int),
  public.repair_workshop(int), public.upgrade_workshop(int) to authenticated;
