-- Achievements (during the round) and medals (when it ends). Both are looks only: no money, no power.
-- Achievements are given the first time the player's list is read after reaching them; medals the first time anyone
-- reads the medals after the round ends. Numbers are provisional.

create table public.achievements (id int primary key, name text not null, note text not null, kind text not null, need bigint not null);
insert into public.achievements values
  (1,'أول القطفة','أول سرقة ناجحة','wins',1), (2,'إيد خفيفة','500 سرقة ناجحة','wins',500),
  (3,'محترف','3,000 سرقة ناجحة','wins',3000), (4,'أسطورة الليل','10,000 سرقة ناجحة','wins',10000),
  (5,'اسمك بيتقال','5,000 احترام','respect',5000), (6,'كلمتك مسموعة','50,000 احترام','respect',50000),
  (7,'هيبة','300,000 احترام','respect',300000),
  (8,'أول مليون','كسبت مليون من السرقة','earn',1000000), (9,'خزنة متحركة','كسبت 25 مليون من السرقة','earn',25000000),
  (10,'قلبه جامد','فشلت 100 مرة وكمّلت','fails',100),
  (11,'عرق الجيم','50 تمرين','train',50), (12,'وحش','500 تمرين','train',500),
  (13,'أول حديدة','اشتريت أول عتاد','gear',1), (14,'ترسانة','15 حتة عتاد','gear',15),
  (15,'صاحب شغل','أول مشروع','project',1), (16,'ملك الحتة','30 مشروع','project',30),
  (17,'تاجر','بعت 100 وحدة بضاعة','trade',100), (18,'حوت الميناء','بعت 3,000 وحدة','trade',3000),
  (19,'تلميذ المعلّم','خلّصت 12 جزء من الحكاية','story',12), (20,'ابن الحارة','15 مهمة من مهمات الحارة','hara',15),
  (21,'صيّاد','10 مرات من صيدة النهارده','catch',10), (22,'نجم الجريدة','5 شارات من أبطال النهارده','heroes',5),
  (23,'معلّم','وصلت مستوى 10','level',10), (24,'الكابو','وصلت مستوى 15','level',15),
  (25,'تحويشة','مليون في البنك','bank',1000000);
create table public.player_achievements (
  player_id uuid not null references public.profiles (id) on delete cascade,
  achievement_id int not null references public.achievements (id),
  at timestamptz not null default now(),
  primary key (player_id, achievement_id)
);

create table public.medals (
  round_no int not null, kind text not null, rank int not null default 1,
  player_id uuid not null references public.profiles (id) on delete cascade,
  title text not null, value bigint not null,
  primary key (round_no, kind, rank)
);
-- a round is awarded once, even if it ends with nobody to award
create table public.medal_rounds (round_no int primary key);

alter table public.achievements enable row level security;
alter table public.player_achievements enable row level security;
alter table public.medals enable row level security;
alter table public.medal_rounds enable row level security;
create policy read_ach on public.achievements for select to authenticated using (true);
create policy read_player_ach on public.player_achievements for select to authenticated using (true);
create policy read_medals on public.medals for select to authenticated using (true);
revoke all on public.achievements, public.player_achievements, public.medals, public.medal_rounds from anon, authenticated;
grant select on public.achievements, public.player_achievements, public.medals to authenticated;

create function private.ach_have(s public.player_state, k text) returns bigint
language sql stable security definer set search_path = '' as $$
  select case k
    when 'wins' then s.rob_wins
    when 'respect' then s.respect
    when 'level' then s.level
    when 'bank' then s.bank
    when 'earn' then (select coalesce(sum(reward), 0) from public.robbery_log where player_id = s.player_id and success)
    when 'fails' then (select count(*) from public.robbery_log where player_id = s.player_id and not success)
    when 'catch' then (select count(*) from public.robbery_log l join public.operations o on o.id = l.operation_id where l.player_id = s.player_id and l.success and o.special)
    when 'train' then (select coalesce(sum(substring(reason from 'x(\d+)$')::int), 0) from public.money_log where player_id = s.player_id and reason like 'train:%')
    when 'trade' then (select coalesce(sum(substring(reason from 'x(\d+)$')::int), 0) from public.money_log where player_id = s.player_id and reason like 'sell_goods:%')
    when 'gear' then (select count(*) from public.player_gear where player_id = s.player_id)
    when 'project' then (select coalesce(sum(qty), 0) from public.player_projects where player_id = s.player_id)
    when 'story' then (select count(*) from public.mission_claims where player_id = s.player_id)
    when 'hara' then (select count(*) from public.hara_claims where player_id = s.player_id)
    when 'heroes' then (select count(*) from public.day_heroes where player_id = s.player_id)
  end::bigint
$$;

create function public.my_achievements() returns table (id int, have bigint, done boolean, fresh boolean)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare s public.player_state; new_ids int[];
begin
  select * into s from public.player_state where player_id = auth.uid();
  if not found then return; end if;
  with got as (
    insert into public.player_achievements (player_id, achievement_id)
    select s.player_id, a.id from public.achievements a where private.ach_have(s, a.kind) >= a.need
    on conflict do nothing returning achievement_id)
  select coalesce(array_agg(achievement_id), '{}') into new_ids from got;
  return query
    select a.id, least(a.need, private.ach_have(s, a.kind)),
      exists (select 1 from public.player_achievements p where p.player_id = s.player_id and p.achievement_id = a.id),
      a.id = any (new_ids)
    from public.achievements a order by a.id;
end $$;

create function private.award_medals(r int) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.medal_rounds values (r) on conflict do nothing;
  if not found then return; end if;
  -- the top three by respect
  insert into public.medals
    select r, 'overall', row_number() over (order by s.respect desc, p.created_at), p.id,
      (array['بطل الجولة', 'التاني على البلد', 'التالت على البلد'])[row_number() over (order by s.respect desc, p.created_at)], s.respect
    from public.player_state s join public.profiles p on p.id = s.player_id
    where s.round_no = r and s.respect > 0 order by s.respect desc, p.created_at limit 3;
  -- the best of each character
  insert into public.medals
    select distinct on (p.class) r, 'class:' || p.class, 1, p.id, 'أحسن ' || regexp_replace(p.class, '^ال', ''), s.respect
    from public.player_state s join public.profiles p on p.id = s.player_id
    where s.round_no = r and s.respect > 0 order by p.class, s.respect desc, p.created_at;
  -- the best of each country
  insert into public.medals
    select distinct on (p.country) r, 'country:' || p.country, 1, p.id, 'أول بلده', s.respect
    from public.player_state s join public.profiles p on p.id = s.player_id
    where s.round_no = r and s.respect > 0 and p.country is not null order by p.country, s.respect desc, p.created_at;
  -- most successful robberies, and most money from them
  insert into public.medals
    select r, 'wins', 1, player_id, 'ملك السرقات', rob_wins from public.player_state where round_no = r and rob_wins > 0 order by rob_wins desc limit 1;
  insert into public.medals
    select r, 'earn', 1, l.player_id, 'أكبر خزنة', sum(l.reward) from public.robbery_log l
      join public.player_state s on s.player_id = l.player_id and s.round_no = r
      join public.rounds x on x.no = r
    where l.success and l.created_at >= x.starts_at and l.created_at < x.ends_at
    group by l.player_id order by sum(l.reward) desc limit 1;
end $$;

-- every medal ever given, newest round first
create function public.medals_list()
returns table (round_no int, kind text, rank int, title text, value bigint, name text, class text, female boolean)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare x record;
begin
  if auth.uid() is null then raise exception 'سجّل دخولك الأول.'; end if;
  for x in select r.no from public.rounds r where r.ends_at <= now() and not exists (select 1 from public.medal_rounds m where m.round_no = r.no) loop
    perform private.award_medals(x.no);
  end loop;
  return query select m.round_no, m.kind, m.rank, m.title, m.value, p.name, p.class, p.female
    from public.medals m join public.profiles p on p.id = m.player_id order by m.round_no desc, m.kind, m.rank limit 200;
end $$;

drop function public.leaderboard();
create function public.leaderboard()
returns table (name text, class text, female boolean, level int, respect int, country text, online boolean, name_effect text, badges int, achievements int, medals int)
language sql security definer stable set search_path = '' as $$
  select p.name, p.class, p.female, s.level, s.respect, p.country, s.last_seen > now() - interval '3 minutes', p.name_effect,
    (select count(*)::int from public.day_heroes h where h.player_id = p.id and h.round_no = s.round_no),
    (select count(*)::int from public.player_achievements a where a.player_id = p.id),
    (select count(*)::int from public.medals m where m.player_id = p.id)
  from public.player_state s join public.profiles p on p.id = s.player_id
  where auth.uid() is not null
    and s.round_no = (select max(r.no) from public.rounds r where r.starts_at <= now())
  order by s.respect desc, p.created_at
  limit 100
$$;

revoke execute on function private.ach_have(public.player_state, text), private.award_medals(int) from public, anon, authenticated;
revoke execute on function public.my_achievements(), public.medals_list(), public.leaderboard() from public, anon;
grant execute on function public.my_achievements(), public.medals_list(), public.leaderboard() to authenticated;
