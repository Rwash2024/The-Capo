-- Training (phase B), from the prototype's three places: the captain's gym (arm), uncle Hassan the teacher (brain),
-- and the elders' sitting (charisma). Three exercises each; an exercise costs energy and game money and gives points.
-- Training gives more points per energy than robbing, but at most 60 points per game day (6 hours).
-- Your class's own skill gets +20%: thief = brain, bully = arm, trader and fixer = charisma. Numbers are provisional.

create table public.exercises (
  id int primary key,
  skill text not null check (skill in ('arm', 'brain', 'charisma')),
  name text not null,
  energy int not null,
  points int not null,
  price bigint not null
);
alter table public.exercises enable row level security;
create policy read_exercises on public.exercises for select to authenticated using (true);
grant select on public.exercises to authenticated;
insert into public.exercises values
  (1, 'arm',      'رفع حديد',                 5,  3,  100),
  (2, 'arm',      'ملاكمة مع الكابتن',        12, 8,  400),
  (3, 'arm',      'مصارعة في الحارة',         20, 14, 800),
  (4, 'brain',    'قراية خرايط المدينة',      5,  3,  100),
  (5, 'brain',    'تفتح خزنة تدريب',          12, 8,  400),
  (6, 'brain',    'تدرس مواعيد الدوريات',      20, 14, 800),
  (7, 'charisma', 'تقعد مع كبير الحي',        5,  3,  150),
  (8, 'charisma', 'تكلم الناس في السوق',      12, 8,  300),
  (9, 'charisma', 'تحضر فرح شعبي',            20, 14, 1000);

alter table public.player_state add column train_day int not null default 0;
alter table public.player_state add column train_points int not null default 0;

-- one exercise, up to p_times in a row, stopping at the daily cap, the energy or the money
create function public.train(p_exercise int, p_times int default 1) returns json
language plpgsql security definer set search_path = '' as $$
declare s public.player_state; x public.exercises; g record; cls text; pts int; n int := 0; total int := 0; spent bigint := 0;
begin
  s := private.sync_state();
  perform private.assert_free(s);
  select * into x from public.exercises where id = p_exercise;
  if not found then raise exception 'التمرين ده مش موجود.'; end if;
  select * into g from private.game_day(s.round_no);
  if s.train_day <> g.day then s.train_day := g.day; s.train_points := 0; end if;
  select class into cls from public.profiles where id = s.player_id;
  pts := x.points + case when (cls = 'الحرامي' and x.skill = 'brain') or (cls = 'البلطجي' and x.skill = 'arm')
    or (cls in ('التاجر', 'المخلّص') and x.skill = 'charisma') then ceil(x.points * 0.2)::int else 0 end;

  if s.train_points >= 60 then raise exception 'خلّصت تمرين النهارده (60 نقطة). استنى يوم اللعبة الجاي.'; end if;
  if s.energy < x.energy then raise exception 'الطاقة مش كفاية.'; end if;
  if s.cash < x.price then raise exception 'فلوسك مش كفاية.'; end if;

  while n < least(greatest(p_times, 1), 50) and s.train_points < 60 and s.energy >= x.energy and s.cash >= x.price loop
    if s.energy >= s.max_energy then s.energy_at := now(); end if;
    s.energy := s.energy - x.energy;
    s.cash := s.cash - x.price;
    spent := spent + x.price;
    total := total + least(pts, 60 - s.train_points);
    s.train_points := s.train_points + least(pts, 60 - s.train_points);
    n := n + 1;
  end loop;
  -- what was gained goes to the skill
  if x.skill = 'arm' then s.skill_arm := s.skill_arm + total;
  elsif x.skill = 'brain' then s.skill_brain := s.skill_brain + total;
  else s.skill_charisma := s.skill_charisma + total; end if;

  update public.player_state set energy = s.energy, energy_at = s.energy_at, cash = s.cash, skill_arm = s.skill_arm,
    skill_brain = s.skill_brain, skill_charisma = s.skill_charisma, train_day = s.train_day, train_points = s.train_points
    where player_id = s.player_id;
  insert into public.money_log (player_id, reason, amount, balance) values (s.player_id, 'train:' || x.id || 'x' || n, -spent, s.cash);
  return json_build_object('times', n, 'points', total, 'skill', x.skill, 'state', row_to_json(s));
end $$;

revoke execute on function public.train(int, int) from public, anon;
grant execute on function public.train(int, int) to authenticated;
