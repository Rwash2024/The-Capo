-- Phase B, part 1 (owner, 2026-11-29): a different day every game day (6 hours).
-- Each game day has one event from events_catalog, and some days have "today's catch": a special robbery that only
-- works that day. The last 8 game days of a round are "the final days" (+50% money).
-- The plan for a round is drawn once, when the round is created. Numbers are provisional.

create table public.events_catalog (
  kind text primary key,
  name text not null,
  note text not null,             -- one line for the newspaper
  chance_mult numeric not null default 1,
  gain_mult numeric not null default 1,
  jail_mult numeric not null default 1,
  price_mult numeric not null default 1
);
alter table public.events_catalog enable row level security;
create policy read_events on public.events_catalog for select to authenticated using (true);
grant select on public.events_catalog to authenticated;
insert into public.events_catalog values
  ('normal',    'يوم عادي',        'البلد هادية، وكل حاجة بسعرها.', 1, 1, 1, 1),
  ('crackdown', 'حملة',            'البوليس منتشر: السرقة أصعب (الفرصة ×0.8)، بس المكسب أكبر (×1.4).', 0.8, 1.4, 1, 1),
  ('season',    'موسم',            'البلد فيها فلوس: كل سرقة بتكسّب أكتر (×1.25).', 1, 1.25, 1, 1),
  ('slump',     'سوق نايم',        'الحال واقف: المكسب أقل (×0.8). يوم كويس للقهوة والتمرين.', 1, 0.8, 1, 1),
  ('amnesty',   'عفو عام',         'الحجز النهارده بنص المدة.', 1, 1, 0.5, 1),
  ('cafe_deal', 'قعدة حلوة',       'القهوة والمطعم بخصم 30%.', 1, 1, 1, 0.7),
  ('final',     'الأيام الأخيرة',  'الجولة قربت تخلص: كل سرقة بتكسّب +50%، والترتيب بيسخن.', 1, 1.5, 1, 1);

-- special robberies, one of them is "today's catch" on some days. Hidden from the normal list
alter table public.operations add column special boolean not null default false;
insert into public.operations (id, district, name, energy, power, min_level, special) values
  (31, 'hara',   'نقطة فرح المعلّم',      10, 60,  1, true),
  (32, 'black',  'شنطة تاجر العملة',      15, 140, 2, true),
  (33, 'port',   'شحنة دهب على الرصيف',  25, 300, 3, true),
  (34, 'towers', 'عربية نقل الفلوس',      35, 500, 4, true);

create table public.round_days (
  round_no int not null references public.rounds (no) on delete cascade,
  day int not null,
  event text not null references public.events_catalog (kind),
  special_op int references public.operations (id),
  primary key (round_no, day)
);
alter table public.round_days enable row level security;
create policy read_round_days on public.round_days for select to authenticated using (true);
grant select on public.round_days to authenticated;

-- draws the plan: days 1-2 normal, the last 8 days final, and the rest shuffled from a fixed bag of events.
-- A catch on about one day in four (never on days 1-2)
create function private.plan_round(r int) returns void
language plpgsql security definer set search_path = '' as $$
declare total int;
begin
  select round(extract(epoch from ends_at - starts_at) / 21600)::int into total from public.rounds where no = r;
  delete from public.round_days where round_no = r;
  insert into public.round_days (round_no, day, event)
  select r, d, case when d <= 2 then 'normal' when d > total - 8 then 'final' else 'normal' end
  from generate_series(1, total) d;
  with bag as (
    select k, row_number() over (order by random()) n from (
      select unnest(array_fill('crackdown'::text, array[8]) || array_fill('season'::text, array[8])
        || array_fill('slump'::text, array[6]) || array_fill('amnesty'::text, array[5])
        || array_fill('cafe_deal'::text, array[7])) k) b),
    slots as (select d, row_number() over (order by random()) n from generate_series(3, total - 8) d)
  update public.round_days rd set event = bag.k from bag join slots using (n)
    where rd.round_no = r and rd.day = slots.d;
  -- a different catch each time (the day in the subquery makes it run per row)
  update public.round_days rd set special_op = (select o.id from public.operations o where o.special and rd.day > 0 order by random() limit 1)
    where rd.round_no = r and rd.day > 2 and random() < 0.25;
end $$;

create function private.plan_new_round() returns trigger
language plpgsql security definer set search_path = '' as $$
begin perform private.plan_round(new.no); return new; end $$;
create trigger plan_round_days after insert on public.rounds for each row execute function private.plan_new_round();

select private.plan_round(no) from public.rounds;

-- the caller's round day today, and its row
create function private.today(r int) returns public.round_days
language sql stable security definer set search_path = '' as $$
  select d.* from public.round_days d join public.rounds x on x.no = d.round_no
  where d.round_no = r and d.day = floor(extract(epoch from now() - x.starts_at) / 21600)::int + 1
$$;

create or replace function public.rob(p_operation int) returns json
language plpgsql security definer set search_path = '' as $$
declare s public.player_state; o public.operations; chance int; win boolean; gain bigint := 0;
  skill text; mins int; protected boolean; up int := 0; nxt public.levels; td public.round_days; ev public.events_catalog;
begin
  s := private.sync_state();
  perform private.assert_free(s);
  select * into o from public.operations where id = p_operation;
  if not found then raise exception 'العملية دي مش موجودة.'; end if;
  td := private.today(s.round_no);
  select * into ev from public.events_catalog where kind = coalesce(td.event, 'normal');
  if o.special and o.id is distinct from td.special_op then raise exception 'السرقة دي مش متاحة النهارده.'; end if;
  if s.level < o.min_level then raise exception 'الحي ده بيتفتح في مستوى %.', o.min_level; end if;
  if s.energy < o.energy then raise exception 'الطاقة مش كفاية.'; end if;

  chance := greatest(5, least(100, round((s.skill_arm + s.skill_brain)::numeric / o.power * 100 * ev.chance_mult)));
  win := random() * 100 < chance;
  if s.energy >= s.max_energy then s.energy_at := now(); end if;
  s.energy := s.energy - o.energy;

  if win then
    -- today's catch pays double
    gain := round(o.power * o.energy * 3 * (0.8 + random() * 0.4) * ev.gain_mult * case when o.special then 2 else 1 end);
    s.cash := s.cash + gain;
    s.respect := s.respect + o.energy * 2;
    s.rob_wins := s.rob_wins + 1;
    if random() < 0.5 then s.skill_arm := s.skill_arm + 1; skill := 'arm';
    else s.skill_brain := s.skill_brain + 1; skill := 'brain'; end if;
    insert into public.money_log (player_id, reason, amount, balance) values (s.player_id, 'robbery', gain, s.cash);
    loop
      select * into nxt from public.levels where level = s.level + 1;
      exit when not found or s.rob_wins < nxt.wins or s.respect < nxt.respect;
      s.level := s.level + 1;
      s.max_coupons := s.max_coupons + 20;
      up := up + 1;
    end loop;
  else
    select p.created_at > now() - interval '3 days' into protected from public.profiles p where p.id = s.player_id;
    if not protected then
      mins := greatest(1, round(greatest(2, least(45, 5 + greatest(1, round(o.energy * (100 - chance) / 50.0)) * 2)) * ev.jail_mult));
      s.jail_until := now() + mins * interval '1 minute';
    end if;
  end if;

  update public.player_state set energy = s.energy, energy_at = s.energy_at, cash = s.cash, respect = s.respect,
    skill_arm = s.skill_arm, skill_brain = s.skill_brain, jail_until = s.jail_until, rob_wins = s.rob_wins,
    level = s.level, max_coupons = s.max_coupons where player_id = s.player_id;
  insert into public.robbery_log (player_id, operation_id, success, reward) values (s.player_id, o.id, win, gain);
  return json_build_object('success', win, 'chance', chance, 'reward', gain, 'skill', skill,
    'jail_minutes', coalesce(mins, 0), 'level_up', up, 'state', row_to_json(s));
end $$;

-- the cafe and restaurant charge the day's price (cafe_deal = 30% off). Sleep stays 5 minutes while testing
create or replace function public.order_item(p_item int) returns public.player_state
language plpgsql security definer set search_path = '' as $$
declare s public.player_state; m public.menu_items; price bigint;
begin
  s := private.sync_state();
  perform private.assert_free(s);
  select * into m from public.menu_items where id = p_item;
  if not found then raise exception 'الصنف ده مش في المنيو.'; end if;
  select round(m.price * e.price_mult) into price from public.events_catalog e where e.kind = coalesce((private.today(s.round_no)).event, 'normal');
  if s.energy >= s.max_energy then raise exception 'طاقتك مليانة.'; end if;
  if m.venue = 'cafe' and s.coupons < 1 then raise exception 'خلصت كوبوناتك.'; end if;
  if s.cash < price then raise exception 'فلوسك مش كفاية.'; end if;

  if m.venue = 'cafe' then
    if s.coupons >= s.max_coupons then s.coupons_at := now(); end if;
    s.coupons := s.coupons - 1;
  end if;
  if s.fullness = 0 then s.fullness_at := now(); end if;
  s.cash := s.cash - price;
  s.energy := least(s.max_energy, s.energy + m.energy);
  s.fullness := least(100, s.fullness + m.fill);
  if s.fullness >= 100 then s.asleep_until := now() + interval '5 minutes'; end if;

  update public.player_state set cash = s.cash, energy = s.energy, coupons = s.coupons, coupons_at = s.coupons_at,
    fullness = s.fullness, fullness_at = s.fullness_at, asleep_until = s.asleep_until where player_id = s.player_id;
  insert into public.money_log (player_id, reason, amount, balance) values (s.player_id, 'order:' || m.id, -price, s.cash);
  return s;
end $$;

create or replace function public.fill_up(p_item int) returns json
language plpgsql security definer set search_path = '' as $$
declare s public.player_state; m public.menu_items; n int := 0; spent bigint := 0; price bigint;
begin
  s := private.sync_state();
  perform private.assert_free(s);
  select * into m from public.menu_items where id = p_item;
  if not found then raise exception 'الصنف ده مش في المنيو.'; end if;
  select round(m.price * e.price_mult) into price from public.events_catalog e where e.kind = coalesce((private.today(s.round_no)).event, 'normal');
  if s.energy >= s.max_energy then raise exception 'طاقتك مليانة.'; end if;

  if s.fullness = 0 then s.fullness_at := now(); end if;
  while s.energy < s.max_energy and s.cash >= price and s.fullness + m.fill < 100
    and (m.venue <> 'cafe' or s.coupons >= 1) loop
    if m.venue = 'cafe' then
      if s.coupons >= s.max_coupons then s.coupons_at := now(); end if;
      s.coupons := s.coupons - 1;
    end if;
    s.cash := s.cash - price;
    s.energy := least(s.max_energy, s.energy + m.energy);
    s.fullness := s.fullness + m.fill;
    spent := spent + price;
    n := n + 1;
  end loop;

  if n = 0 then
    if s.fullness + m.fill >= 100 then raise exception 'الشبع عالي: الصنف ده هينيّمك. استنى شوية أو اختار حاجة أخف.'; end if;
    if s.cash < price then raise exception 'فلوسك مش كفاية.'; end if;
    raise exception 'خلصت كوبوناتك.';
  end if;

  update public.player_state set cash = s.cash, energy = s.energy, coupons = s.coupons, coupons_at = s.coupons_at,
    fullness = s.fullness, fullness_at = s.fullness_at where player_id = s.player_id;
  insert into public.money_log (player_id, reason, amount, balance) values (s.player_id, 'fill_up:' || m.id || 'x' || n, -spent, s.cash);
  return json_build_object('times', n, 'cost', spent, 'state', row_to_json(s));
end $$;

revoke execute on function private.plan_round(int), private.plan_new_round(), private.today(int) from public, anon, authenticated;
