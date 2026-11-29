-- Phase B (owner, 2026-11-29): the alley's missions, projects, the warehouse, and the bank with investments.
-- Everything is game money. Numbers are provisional. All of it resets with the round.

-- ---------- projects: money every game day ----------
create table public.projects (
  id int primary key, name text not null, note text not null,
  price bigint not null, income bigint not null, min_level int not null
);
insert into public.projects values
  (1, 'عربية فول',        'الصبح بدري والزباين طابور',   5000,    250,    1),
  (2, 'كشك على الناصية',  'سجاير وحاجة ساقعة',           20000,   1000,   2),
  (3, 'توك توك',          'شغال ليل ونهار',              60000,   3000,   3),
  (4, 'محل موبايلات',     'تصليح وبيع وشرا',             150000,  7500,   5),
  (5, 'ورشة عربيات',      'سمكرة ودوكو',                 400000,  20000,  7),
  (6, 'مخزن في الميناء',  'إيجاره غالي ودخله أغلى',      1000000, 50000,  9),
  (7, 'قاعة أفراح',       'كل ليلة فرح',                 2500000, 125000, 11),
  (8, 'مول صغير',         'دخل الكبار',                  6000000, 300000, 13);
create table public.player_projects (
  player_id uuid not null references public.profiles (id) on delete cascade,
  project_id int not null references public.projects (id),
  qty int not null default 0,
  primary key (player_id, project_id)
);

-- ---------- warehouse: smuggled goods with a price that changes every game day ----------
create table public.goods (id int primary key, name text not null, base_price int not null);
insert into public.goods values (1, 'عطور مهرّبة', 300), (2, 'قطع غيار', 500), (3, 'موبايلات', 900), (4, 'أجهزة إلكترونية', 1600);
create table public.player_goods (
  player_id uuid not null references public.profiles (id) on delete cascade,
  good_id int not null references public.goods (id),
  qty int not null default 0,
  paid bigint not null default 0,   -- what the units in stock cost
  bought_day int not null default 0,
  primary key (player_id, good_id)
);

-- ---------- bank: safe money, and investments that mature after some game days ----------
create table public.bank_plans (id int primary key, name text not null, days int not null, rate numeric not null);
insert into public.bank_plans values (1, 'استثمار سريع', 4, 0.04), (2, 'استثمار الأسبوع', 12, 0.15), (3, 'استثمار المعلّمين', 24, 0.35);
alter table public.player_state add column bank bigint not null default 0;
alter table public.player_state add column invest_plan int references public.bank_plans (id);
alter table public.player_state add column invest_amount bigint not null default 0;
alter table public.player_state add column invest_due int not null default 0;   -- game day it matures
alter table public.player_state add column income_day int not null default 0;   -- last day projects were collected

-- ---------- the alley's missions: three for each level 1-10 ----------
create table public.hara_missions (
  id int primary key, level int not null, title text not null,
  kind text not null check (kind in ('rob', 'weapon', 'armor', 'train', 'project', 'bank', 'trade', 'gearcount')),
  target int, need bigint not null, reward_cash bigint not null default 0, reward_coupons int not null default 0
);
-- 1: rob one of the robberies that level opens
insert into public.hara_missions
select l * 10 + 1, l, 'اعمل "' || o.name || '" ' || (20 + l * 5) || ' مرة ناجحة', 'rob', o.id, 20 + l * 5, 2000 * l * l, 0
from generate_series(1, 10) l
cross join lateral (select id, name from public.operations where not special and min_level = l order by power limit 1) o;
-- 2: gear
insert into public.hara_missions
select l * 10 + 2, l,
  case when l % 2 = 1 then 'خلّي معاك سلاح "' || g.name || '" أو أقوى' else 'خلّي معاك درع "' || g.name || '" أو أقوى' end,
  case when l % 2 = 1 then 'weapon' else 'armor' end, null, g.power, 0, 10 + l * 2
from generate_series(1, 10) l
cross join lateral (select name, power from public.gear where kind = case when l % 2 = 1 then 'weapon' else 'armor' end
  and min_level <= l order by power desc limit 1) g;
-- 3: something else each level
insert into public.hara_missions values
  (13, 1, 'اتمرّن 5 مرات',                      'train',   null, 5,       1000,   10),
  (23, 2, 'امتلك مشروع واحد',                   'project', null, 1,       3000,   10),
  (33, 3, 'حط 20,000$ في البنك',                'bank',    null, 20000,   5000,   10),
  (43, 4, 'بيع 50 وحدة بضاعة من المخزن',        'trade',   null, 50,      10000,  15),
  (53, 5, 'امتلك 4 مشاريع',                     'project', null, 4,       25000,  20),
  (63, 6, 'اتمرّن 40 مرة',                      'train',   null, 40,      40000,  20),
  (73, 7, 'حط 300,000$ في البنك',               'bank',    null, 300000,  50000,  25),
  (83, 8, 'بيع 500 وحدة بضاعة',                 'trade',   null, 500,     90000,  25),
  (93, 9, 'امتلك 15 مشروع',                     'project', null, 15,      150000, 30),
  (103, 10, 'حط 2,000,000$ في البنك',           'bank',    null, 2000000, 250000, 40);
-- the big challenges, open from the start (level 0 in the list)
insert into public.hara_missions values
  (201, 1, 'تحدي كبير: وحش الجيم، 200 تمرين',            'train',     null, 200, 500000,  100),
  (202, 1, 'تحدي كبير: تاجر الحديد، اشتري 15 حتة عتاد',    'gearcount', null, 15,  750000,  60),
  (203, 1, 'تحدي كبير: ملك البضاعة، بيع 5,000 وحدة',       'trade',     null, 5000, 1500000, 100),
  (204, 1, 'تحدي كبير: صاحب الأملاك، 40 مشروع',            'project',   null, 40,  3000000, 150);
create table public.hara_claims (
  player_id uuid not null references public.profiles (id) on delete cascade,
  mission_id int not null references public.hara_missions (id),
  primary key (player_id, mission_id)
);

alter table public.projects enable row level security;
alter table public.player_projects enable row level security;
alter table public.goods enable row level security;
alter table public.player_goods enable row level security;
alter table public.bank_plans enable row level security;
alter table public.hara_missions enable row level security;
alter table public.hara_claims enable row level security;
create policy read_projects on public.projects for select to authenticated using (true);
create policy read_own_projects on public.player_projects for select to authenticated using (player_id = (select auth.uid()));
create policy read_goods on public.goods for select to authenticated using (true);
create policy read_own_goods on public.player_goods for select to authenticated using (player_id = (select auth.uid()));
create policy read_plans on public.bank_plans for select to authenticated using (true);
create policy read_hara on public.hara_missions for select to authenticated using (true);
create policy read_own_hara on public.hara_claims for select to authenticated using (player_id = (select auth.uid()));
revoke all on public.projects, public.player_projects, public.goods, public.player_goods, public.bank_plans,
  public.hara_missions, public.hara_claims from anon, authenticated;
grant select on public.projects, public.player_projects, public.goods, public.player_goods, public.bank_plans,
  public.hara_missions, public.hara_claims to authenticated;

-- ---------- projects ----------
-- each unit costs 15% more than the one before; at most 10 of a kind
create function public.buy_project(p_id int) returns public.player_state
language plpgsql security definer set search_path = '' as $$
declare s public.player_state; p public.projects; n int; cost bigint; d int;
begin
  s := private.sync_state();
  perform private.assert_free(s);
  select * into p from public.projects where id = p_id;
  if not found then raise exception 'المشروع ده مش موجود.'; end if;
  if s.level < p.min_level then raise exception 'المشروع ده بيتفتح في مستوى %.', p.min_level; end if;
  select coalesce(sum(qty), 0) into n from public.player_projects where player_id = s.player_id and project_id = p.id;
  if n >= 10 then raise exception 'وصلت لأقصى عدد من المشروع ده (10).'; end if;
  cost := round(p.price * power(1.15, n));
  if s.cash < cost then raise exception 'فلوسك مش كفاية.'; end if;
  -- the first project starts counting from today
  if not exists (select 1 from public.player_projects where player_id = s.player_id) then
    select day into d from private.game_day(s.round_no);
    s.income_day := d;
  end if;
  s.cash := s.cash - cost;
  s.respect := s.respect + (cost / 2000)::int;   -- money put into projects counts as respect
  insert into public.player_projects (player_id, project_id, qty) values (s.player_id, p.id, 1)
    on conflict (player_id, project_id) do update set qty = public.player_projects.qty + 1;
  -- the level follows respect here too
  s.level := greatest(s.level, (select max(l.level) from public.levels l where s.respect >= l.respect));
  s.max_coupons := 300 + (s.level - 1) * 20;
  update public.player_state set cash = s.cash, income_day = s.income_day, respect = s.respect, level = s.level, max_coupons = s.max_coupons where player_id = s.player_id;
  insert into public.money_log (player_id, reason, amount, balance) values (s.player_id, 'project:' || p.id, -cost, s.cash);
  return s;
end $$;

-- income of the game days since the last collection, at most 4 days
create function public.collect_projects() returns json
language plpgsql security definer set search_path = '' as $$
declare s public.player_state; d int; days int; daily bigint; total bigint;
begin
  s := private.sync_state();
  perform private.assert_free(s);
  select day into d from private.game_day(s.round_no);
  select coalesce(sum(p.income * pp.qty), 0) into daily from public.player_projects pp
    join public.projects p on p.id = pp.project_id where pp.player_id = s.player_id;
  days := least(4, d - s.income_day);
  total := daily * greatest(days, 0);
  if total <= 0 then raise exception 'مفيش دخل لسه. استنى يوم اللعبة الجاي.'; end if;
  s.cash := s.cash + total;
  s.income_day := d;
  update public.player_state set cash = s.cash, income_day = d where player_id = s.player_id;
  insert into public.money_log (player_id, reason, amount, balance) values (s.player_id, 'income', total, s.cash);
  return json_build_object('amount', total, 'days', days, 'state', row_to_json(s));
end $$;

-- ---------- warehouse ----------
create function private.roll(key text) returns numeric
language sql immutable set search_path = '' as $$ select ((hashtext(key) & 1023)::numeric / 1023) $$;
-- the market price of a good on a game day, 70%-140% of its base
create function private.price_of(r int, d int, g int) returns int
language sql stable set search_path = '' as $$
  select round(base_price * (0.7 + 0.7 * private.roll(r || ':' || d || ':' || g)))::int from public.goods where id = g
$$;
-- on about one day in four a ship in the port pays 1.6x for one good
create function private.ship_good(r int, d int) returns int
language sql immutable set search_path = '' as $$
  select case when private.roll(r || ':' || d || ':ship') < 0.25 then 1 + (hashtext(r || ':' || d || ':which') & 3) end
$$;
create function private.store_size(lvl int) returns int
language sql immutable set search_path = '' as $$ select 100 + 50 * (lvl - 1) $$;

create function public.market()
returns table (good_id int, price int, sell int, ship boolean, qty int, paid bigint, can_sell boolean, room int)
language sql security definer stable set search_path = '' as $$
  select g.id, private.price_of(s.round_no, d.day, g.id),
    round(private.price_of(s.round_no, d.day, g.id) * case when private.ship_good(s.round_no, d.day) = g.id then 1.6 else 0.95 end)::int,
    private.ship_good(s.round_no, d.day) is not distinct from g.id,
    coalesce(pg.qty, 0), coalesce(pg.paid, 0), coalesce(pg.qty, 0) > 0 and pg.bought_day < d.day,
    private.store_size(s.level) - (select coalesce(sum(x.qty), 0)::int from public.player_goods x where x.player_id = s.player_id)
  from public.player_state s
  cross join lateral private.game_day(s.round_no) d
  cross join public.goods g
  left join public.player_goods pg on pg.player_id = s.player_id and pg.good_id = g.id
  where s.player_id = auth.uid()
  order by g.id
$$;

create function public.buy_goods(p_good int, p_qty int) returns public.player_state
language plpgsql security definer set search_path = '' as $$
declare s public.player_state; d int; cost bigint; used int;
begin
  s := private.sync_state();
  perform private.assert_free(s);
  if p_qty is null or p_qty < 1 or p_qty > 100000 or not exists (select 1 from public.goods where id = p_good) then raise exception 'الكمية غلط.'; end if;
  select day into d from private.game_day(s.round_no);
  select coalesce(sum(qty), 0) into used from public.player_goods where player_id = s.player_id;
  if used + p_qty > private.store_size(s.level) then raise exception 'المخزن مش هيكفي. بيكبر مع كل مستوى.'; end if;
  cost := private.price_of(s.round_no, d, p_good)::bigint * p_qty;
  if s.cash < cost then raise exception 'فلوسك مش كفاية.'; end if;
  s.cash := s.cash - cost;
  insert into public.player_goods (player_id, good_id, qty, paid, bought_day) values (s.player_id, p_good, p_qty, cost, d)
    on conflict (player_id, good_id) do update set qty = public.player_goods.qty + p_qty, paid = public.player_goods.paid + cost, bought_day = d;
  update public.player_state set cash = s.cash where player_id = s.player_id;
  insert into public.money_log (player_id, reason, amount, balance) values (s.player_id, 'buy_goods:' || p_good || 'x' || p_qty, -cost, s.cash);
  return s;
end $$;

-- sells everything of one good; not on the day it was bought (the price has to change first)
create function public.sell_goods(p_good int) returns json
language plpgsql security definer set search_path = '' as $$
declare s public.player_state; d int; pg public.player_goods; unit int; total bigint;
begin
  s := private.sync_state();
  perform private.assert_free(s);
  select day into d from private.game_day(s.round_no);
  select * into pg from public.player_goods where player_id = s.player_id and good_id = p_good;
  if not found or pg.qty = 0 then raise exception 'مفيش بضاعة من دي في المخزن.'; end if;
  if pg.bought_day >= d then raise exception 'استنى يوم اللعبة الجاي: السعر لسه متغيرش من ساعة ما اشتريت.'; end if;
  unit := round(private.price_of(s.round_no, d, p_good) * case when private.ship_good(s.round_no, d) = p_good then 1.6 else 0.95 end);
  total := unit::bigint * pg.qty;
  s.cash := s.cash + total;
  update public.player_goods set qty = 0, paid = 0 where player_id = s.player_id and good_id = p_good;
  update public.player_state set cash = s.cash where player_id = s.player_id;
  insert into public.money_log (player_id, reason, amount, balance) values (s.player_id, 'sell_goods:' || p_good || 'x' || pg.qty, total, s.cash);
  return json_build_object('amount', total, 'qty', pg.qty, 'profit', total - pg.paid, 'state', row_to_json(s));
end $$;

-- ---------- bank ----------
-- p_amount > 0 deposits (5% fee), p_amount < 0 withdraws (free)
create function public.bank_move(p_amount bigint) returns public.player_state
language plpgsql security definer set search_path = '' as $$
declare s public.player_state;
begin
  s := private.sync_state();
  if p_amount is null or p_amount = 0 then raise exception 'اكتب المبلغ.'; end if;
  if p_amount > 0 then
    if p_amount < 100 then raise exception 'أقل إيداع 100$.'; end if;
    if s.cash < p_amount then raise exception 'فلوسك مش كفاية.'; end if;
    s.cash := s.cash - p_amount;
    s.bank := s.bank + p_amount - ceil(p_amount * 0.05);
  else
    if s.bank < -p_amount then raise exception 'الرصيد في البنك مش كفاية.'; end if;
    s.bank := s.bank + p_amount;
    s.cash := s.cash - p_amount;
  end if;
  update public.player_state set cash = s.cash, bank = s.bank where player_id = s.player_id;
  insert into public.money_log (player_id, reason, amount, balance) values (s.player_id, 'bank', -p_amount, s.cash);
  return s;
end $$;

-- one investment at a time, from the cash in hand; it has to mature before the round ends
create function public.invest(p_plan int, p_amount bigint) returns public.player_state
language plpgsql security definer set search_path = '' as $$
declare s public.player_state; p public.bank_plans; d int; total int; top bigint;
begin
  s := private.sync_state();
  perform private.assert_free(s);
  select * into p from public.bank_plans where id = p_plan;
  if not found then raise exception 'الخطة دي مش موجودة.'; end if;
  if s.invest_plan is not null then raise exception 'عندك استثمار شغال. استنى لما يخلص.'; end if;
  top := 200000::bigint * s.level;
  if p_amount is null or p_amount < 1000 or p_amount > top then raise exception 'المبلغ من 1,000$ لـ %$ في مستواك.', top; end if;
  if s.cash < p_amount then raise exception 'فلوسك مش كفاية.'; end if;
  select day into d from private.game_day(s.round_no);
  select round(extract(epoch from ends_at - starts_at) / 21600)::int into total from public.rounds where no = s.round_no;
  if d + p.days > total then raise exception 'مفيش وقت: الجولة هتخلص قبل ما الاستثمار ده يخلص.'; end if;
  s.cash := s.cash - p_amount;
  s.invest_plan := p.id;
  s.invest_amount := p_amount;
  s.invest_due := d + p.days;
  update public.player_state set cash = s.cash, invest_plan = p.id, invest_amount = p_amount, invest_due = s.invest_due where player_id = s.player_id;
  insert into public.money_log (player_id, reason, amount, balance) values (s.player_id, 'invest:' || p.id, -p_amount, s.cash);
  return s;
end $$;

create function public.collect_investment() returns json
language plpgsql security definer set search_path = '' as $$
declare s public.player_state; d int; total bigint;
begin
  s := private.sync_state();
  if s.invest_plan is null then raise exception 'مفيش استثمار شغال.'; end if;
  select day into d from private.game_day(s.round_no);
  if d < s.invest_due then raise exception 'لسه مخلصش. بيخلص يوم %.', s.invest_due; end if;
  select round(s.invest_amount * (1 + rate)) into total from public.bank_plans where id = s.invest_plan;
  s.cash := s.cash + total;
  s.invest_plan := null;
  s.invest_amount := 0;
  s.invest_due := 0;
  update public.player_state set cash = s.cash, invest_plan = null, invest_amount = 0, invest_due = 0 where player_id = s.player_id;
  insert into public.money_log (player_id, reason, amount, balance) values (s.player_id, 'invest_return', total, s.cash);
  return json_build_object('amount', total, 'state', row_to_json(s));
end $$;

-- ---------- the alley's missions ----------
create function private.hara_have(s public.player_state, m public.hara_missions) returns bigint
language sql stable security definer set search_path = '' as $$
  select case m.kind
    when 'rob' then (select count(*) from public.robbery_log where player_id = s.player_id and operation_id = m.target and success)
    when 'weapon' then (select coalesce(max(g.power), 0) from public.player_gear x join public.gear g on g.id = x.gear_id where x.player_id = s.player_id and g.kind = 'weapon')
    when 'armor' then (select coalesce(max(g.power), 0) from public.player_gear x join public.gear g on g.id = x.gear_id where x.player_id = s.player_id and g.kind = 'armor')
    when 'train' then (select coalesce(sum(substring(reason from 'x(\d+)$')::int), 0) from public.money_log where player_id = s.player_id and reason like 'train:%')
    when 'project' then (select coalesce(sum(qty), 0) from public.player_projects where player_id = s.player_id)
    when 'bank' then s.bank
    when 'gearcount' then (select count(*) from public.player_gear where player_id = s.player_id)
    when 'trade' then (select coalesce(sum(substring(reason from 'x(\d+)$')::int), 0) from public.money_log where player_id = s.player_id and reason like 'sell_goods:%')
  end::bigint
$$;

create function public.my_hara() returns table (id int, have bigint, claimed boolean)
language sql security definer stable set search_path = '' as $$
  select m.id, least(m.need, private.hara_have(s, m)),
    exists (select 1 from public.hara_claims c where c.player_id = s.player_id and c.mission_id = m.id)
  from public.player_state s join public.hara_missions m on m.level <= s.level
  where s.player_id = auth.uid()
  order by m.level, m.id
$$;

create function public.claim_hara(p_id int) returns json
language plpgsql security definer set search_path = '' as $$
declare s public.player_state; m public.hara_missions;
begin
  s := private.sync_state();
  select * into m from public.hara_missions where id = p_id;
  if not found then raise exception 'المهمة دي مش موجودة.'; end if;
  if m.level > s.level then raise exception 'المهمة دي بتتفتح في مستوى %.', m.level; end if;
  if exists (select 1 from public.hara_claims where player_id = s.player_id and mission_id = m.id) then raise exception 'استلمت الجايزة دي قبل كده.'; end if;
  if private.hara_have(s, m) < m.need then raise exception 'لسه مخلصتش المطلوب.'; end if;
  insert into public.hara_claims (player_id, mission_id) values (s.player_id, m.id);
  s.cash := s.cash + m.reward_cash;
  s.coupons := s.coupons + m.reward_coupons;
  update public.player_state set cash = s.cash, coupons = s.coupons where player_id = s.player_id;
  if m.reward_cash > 0 then
    insert into public.money_log (player_id, reason, amount, balance) values (s.player_id, 'hara:' || m.id, m.reward_cash, s.cash);
  end if;
  return json_build_object('cash', m.reward_cash, 'coupons', m.reward_coupons, 'state', row_to_json(s));
end $$;

revoke execute on function private.roll(text), private.price_of(int, int, int), private.ship_good(int, int), private.store_size(int),
  private.hara_have(public.player_state, public.hara_missions) from public, anon, authenticated;
revoke execute on function public.buy_project(int), public.collect_projects(), public.market(), public.buy_goods(int, int),
  public.sell_goods(int), public.bank_move(bigint), public.invest(int, bigint), public.collect_investment(), public.my_hara(),
  public.claim_hara(int) from public, anon;
grant execute on function public.buy_project(int), public.collect_projects(), public.market(), public.buy_goods(int, int),
  public.sell_goods(int), public.bank_move(bigint), public.invest(int, bigint), public.collect_investment(), public.my_hara(),
  public.claim_hara(int) to authenticated;
