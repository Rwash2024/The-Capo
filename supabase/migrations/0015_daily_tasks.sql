-- Phase B, part 2 (owner, 2026-11-29): three tasks every game day, the same for everyone.
-- Progress counts only what happened inside the current game day (6 hours). Rewards are coupons and game money,
-- times x1 in the first third of the round, x2 in the second and x3 in the last. Numbers are provisional.

create table public.daily_tasks (
  id int primary key,
  title text not null,
  kind text not null check (kind in ('wins', 'district', 'cafe', 'refill', 'earn', 'catch', 'fill')),
  target text,                   -- district for 'district'
  need int not null,
  reward_coupons int not null default 0,
  reward_cash bigint not null default 0
);
alter table public.daily_tasks enable row level security;
create policy read_daily_tasks on public.daily_tasks for select to authenticated using (true);
grant select on public.daily_tasks to authenticated;
insert into public.daily_tasks values
  (1,  'اعمل 20 سرقة ناجحة',                 'wins',     null,     20,    10, 2000),
  (2,  'اعمل 50 سرقة ناجحة',                 'wins',     null,     50,    20, 5000),
  (3,  'اكسب 20,000$ من السرقة',             'earn',     null,     20000, 10, 0),
  (4,  'اكسب 100,000$ من السرقة',            'earn',     null,     100000, 25, 0),
  (5,  'اطلب 3 مرات من القهوة',              'cafe',     null,     3,     5,  1000),
  (6,  'استخدم "املا طاقتي" مرة',            'fill',     null,     1,     5,  1000),
  (7,  'اعمل شحن كامل مرة',                  'refill',   null,     1,     10, 0),
  (8,  'اعمل 15 سرقة ناجحة في الحارة القديمة', 'district', 'hara',  15,    10, 1500),
  (9,  'اعمل 15 سرقة ناجحة في السوق السودا',  'district', 'black', 15,    15, 3000),
  (10, 'اعمل 15 سرقة ناجحة في الميناء',       'district', 'port',  15,    15, 5000),
  (11, 'اعمل 15 سرقة ناجحة في الأبراج',       'district', 'towers', 15,   20, 8000),
  (12, 'اعمل 15 سرقة ناجحة في الصحرا',        'district', 'desert', 15,   25, 12000),
  (13, 'اعمل صيدة النهارده 3 مرات ناجحة',     'catch',    null,     3,     20, 5000);

alter table public.round_days add column tasks int[] not null default '{}';

-- three tasks a day: always one about robberies, one about the cafe/restaurant/refill, and one more.
-- On a catch day the third one is the catch. Districts above the hara are kept for later days
create function private.plan_tasks(r int) returns void
language plpgsql security definer set search_path = '' as $$
declare d record; total int; a int; b int; c int;
begin
  select count(*) into total from public.round_days where round_no = r;
  for d in select * from public.round_days where round_no = r order by day loop
    a := (array[1, 1, 2, 3, 4])[1 + floor(random() * 5)::int];
    b := (array[5, 6, 7])[1 + floor(random() * 3)::int];
    if d.special_op is not null then c := 13;
    else c := (array[8, 8, 9, 10, 11, 12])[1 + floor(random() * least(6, 2 + d.day * 5 / greatest(total, 1)))::int];
    end if;
    update public.round_days set tasks = array[a, b, c] where round_no = r and day = d.day;
  end loop;
end $$;

create or replace function private.plan_new_round() returns trigger
language plpgsql security definer set search_path = '' as $$
begin perform private.plan_round(new.no); perform private.plan_tasks(new.no); return new; end $$;

select private.plan_tasks(no) from public.rounds;

create table public.daily_claims (
  player_id uuid not null references public.profiles (id) on delete cascade,
  round_no int not null,
  day int not null,
  task_id int not null references public.daily_tasks (id),
  claimed_at timestamptz not null default now(),
  primary key (player_id, round_no, day, task_id)
);
alter table public.daily_claims enable row level security;
create policy read_own_daily on public.daily_claims for select to authenticated using (player_id = (select auth.uid()));
grant select on public.daily_claims to authenticated;

-- the current game day of a round, its start and end, and the reward multiplier
create function private.game_day(r int, out day int, out starts timestamptz, out ends timestamptz, out mult int)
language sql stable security definer set search_path = '' as $$
  select x.d, x.s0 + (x.d - 1) * interval '6 hours', x.s0 + x.d * interval '6 hours',
    case when x.d * 3 <= x.total then 1 when x.d * 3 <= x.total * 2 then 2 else 3 end
  from (select floor(extract(epoch from now() - starts_at) / 21600)::int + 1 d, starts_at s0,
          round(extract(epoch from ends_at - starts_at) / 21600)::int total from public.rounds where no = r) x
$$;

create function private.daily_have(uid uuid, t public.daily_tasks, f timestamptz, u timestamptz, catch_op int) returns bigint
language sql stable security definer set search_path = '' as $$
  select case t.kind
    when 'wins' then (select count(*) from public.robbery_log where player_id = uid and success and created_at >= f and created_at < u)
    when 'earn' then (select coalesce(sum(reward), 0) from public.robbery_log where player_id = uid and success and created_at >= f and created_at < u)
    when 'district' then (select count(*) from public.robbery_log l join public.operations o on o.id = l.operation_id
        where l.player_id = uid and l.success and o.district = t.target and l.created_at >= f and l.created_at < u)
    when 'catch' then (select count(*) from public.robbery_log where player_id = uid and success and operation_id = catch_op and created_at >= f and created_at < u)
    when 'cafe' then (select count(*) from public.money_log g join public.menu_items i on i.id = substring(g.reason from '^(?:order|fill_up):(\d+)')::int
        where g.player_id = uid and i.venue = 'cafe' and g.created_at >= f and g.created_at < u)
    when 'fill' then (select count(*) from public.money_log where player_id = uid and reason like 'fill_up:%' and created_at >= f and created_at < u)
    when 'refill' then (select count(*) from public.money_log where player_id = uid and reason = 'full_refill' and created_at >= f and created_at < u)
  end
$$;

create function public.my_daily()
returns table (id int, have bigint, claimed boolean, mult int, day int, ends timestamptz)
language sql security definer stable set search_path = '' as $$
  select t.id, least(t.need, private.daily_have(auth.uid(), t, g.starts, g.ends, d.special_op)),
    exists (select 1 from public.daily_claims c where c.player_id = auth.uid() and c.round_no = s.round_no and c.day = g.day and c.task_id = t.id),
    g.mult, g.day, g.ends
  from public.player_state s
  cross join lateral private.game_day(s.round_no) g
  join public.round_days d on d.round_no = s.round_no and d.day = g.day
  cross join lateral unnest(d.tasks) with ordinality u(task_id, pos)
  join public.daily_tasks t on t.id = u.task_id
  where s.player_id = auth.uid()
  order by u.pos
$$;

create function public.claim_daily(p_task int) returns json
language plpgsql security definer set search_path = '' as $$
declare s public.player_state; g record; d public.round_days; t public.daily_tasks; cash bigint; coupons int;
begin
  s := private.sync_state();
  select * into g from private.game_day(s.round_no);
  select * into d from public.round_days where round_no = s.round_no and day = g.day;
  if not found or not (p_task = any (d.tasks)) then raise exception 'المهمة دي مش من مهام النهارده.'; end if;
  select * into t from public.daily_tasks where id = p_task;
  if exists (select 1 from public.daily_claims where player_id = s.player_id and round_no = s.round_no and day = g.day and task_id = t.id) then
    raise exception 'استلمت الجايزة دي النهارده.';
  end if;
  if private.daily_have(s.player_id, t, g.starts, g.ends, d.special_op) < t.need then raise exception 'لسه مخلصتش المهمة.'; end if;

  cash := t.reward_cash * g.mult;
  coupons := t.reward_coupons * g.mult;
  insert into public.daily_claims (player_id, round_no, day, task_id) values (s.player_id, s.round_no, g.day, t.id);
  s.cash := s.cash + cash;
  s.coupons := s.coupons + coupons;
  update public.player_state set cash = s.cash, coupons = s.coupons where player_id = s.player_id;
  if cash > 0 then
    insert into public.money_log (player_id, reason, amount, balance) values (s.player_id, 'daily:' || t.id, cash, s.cash);
  end if;
  return json_build_object('cash', cash, 'coupons', coupons, 'state', row_to_json(s));
end $$;

revoke execute on function private.plan_tasks(int), private.game_day(int),
  private.daily_have(uuid, public.daily_tasks, timestamptz, timestamptz, int) from public, anon, authenticated;
revoke execute on function public.my_daily(), public.claim_daily(int) from public, anon;
grant execute on function public.my_daily(), public.claim_daily(int) to authenticated;
