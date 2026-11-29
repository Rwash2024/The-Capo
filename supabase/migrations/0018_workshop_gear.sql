-- The master's workshop (owner, 2026-11-29: "more weapons and armour, like the old game").
-- 15 weapons and 12 armours, written for this game, for game money only, each opening at a level.
-- One weapon and one armour are in use at a time; buying one puts it in use, and owned ones can be switched.
-- What they do now, before fights exist:
--   weapon: its power is added to robbery power (arm + brain + weapon)
--   armour: shortens jail time by defence/5 percent, at most 40%
-- In fights (phase C) the weapon is attack and the armour is defence. Gear resets with the round. Numbers are provisional.

create table public.gear (
  id int primary key,
  kind text not null check (kind in ('weapon', 'armor')),
  name text not null,
  note text not null,
  power int not null,            -- attack for a weapon, defence for an armour
  price bigint not null,
  min_level int not null default 1
);
alter table public.gear enable row level security;
create policy read_gear on public.gear for select to authenticated using (true);
grant select on public.gear to authenticated;
insert into public.gear values
  (1,  'weapon', 'شومة',                 'سلاح الحارة الأول',                5,   400,     1),
  (2,  'weapon', 'مطواة',                'صغيرة وسريعة',                     12,  1500,    1),
  (3,  'weapon', 'جنزير',                'بيخوّف قبل ما يضرب',               20,  3500,    2),
  (4,  'weapon', 'عصاية كهربا',          'بتشل اللي قدامك',                  35,  8000,    3),
  (5,  'weapon', 'ماسورة حديد',          'تقيلة على أي حد',                  50,  18000,   4),
  (6,  'weapon', 'سنجة',                 'مسنونة على الآخر',                 70,  35000,   5),
  (7,  'weapon', 'بلطة',                 'شغل تقيل',                         95,  60000,   6),
  (8,  'weapon', 'كلب حراسة شرس',        'بيمشي جنبك وبيخوّف الشارع',        125, 100000,  7),
  (9,  'weapon', 'سيف الحارة',           'متعلّق في القهوة من زمان',          160, 160000,  8),
  (10, 'weapon', 'مرزبّة الأسطى',        'من إيد الأسطى نفسه',               200, 250000,  9),
  (11, 'weapon', 'عصاية كهربا تقيلة',    'نسخة الكبار',                      250, 380000,  10),
  (12, 'weapon', 'شنطة عدّة المعلّم',     'كل أداة لها لازمة',                 310, 550000,  11),
  (13, 'weapon', 'كلبين بيتبول',         'محدش بيقرّب',                       380, 800000,  12),
  (14, 'weapon', 'عربية نص نقل للاقتحام', 'بتدخل من الحيطة',                  460, 1150000, 13),
  (15, 'weapon', 'مرزبّة دهب',           'سلاح الكابو',                       560, 1600000, 15),
  (51, 'armor',  'جاكت جلد',             'بيقلل الضرب شوية',                 5,   500,     1),
  (52, 'armor',  'خوذة موتوسيكل',        'بتحمي الدماغ',                     8,   1200,    1),
  (53, 'armor',  'صديري واقي',           'حماية محترمة',                     15,  3000,    2),
  (54, 'armor',  'جاكت جينز مبطّن',      'شكله عادي وتحته حكاية',            22,  7000,    3),
  (55, 'armor',  'درع حديد',             'تقيل بس يستاهل',                   32,  15000,   4),
  (56, 'armor',  'ترينج بطبقات',         'خفيف وبيستحمل',                    45,  30000,   5),
  (57, 'armor',  'صديري كيفلار',         'شغل محترفين',                      60,  55000,   7),
  (58, 'armor',  'خوذة ودرع كامل',       'من راسك لرجلك',                    80,  95000,   8),
  (59, 'armor',  'طقم حماية كامل',       'أحسن حماية في السوق',              105, 150000,  9),
  (60, 'armor',  'بدلة الحراسة',         'زي حراس الكبار',                   135, 240000,  11),
  (61, 'armor',  'درع الأسطى الخاص',     'معمول على مقاسك',                  170, 400000,  13),
  (62, 'armor',  'طقم الكابو',           'محدش يقدر عليك',                   210, 650000,  15);

create table public.player_gear (
  player_id uuid not null references public.profiles (id) on delete cascade,
  gear_id int not null references public.gear (id),
  bought_at timestamptz not null default now(),
  primary key (player_id, gear_id)
);
alter table public.player_gear enable row level security;
create policy read_own_gear on public.player_gear for select to authenticated using (player_id = (select auth.uid()));
grant select on public.player_gear to authenticated;

alter table public.player_state add column weapon_id int references public.gear (id);
alter table public.player_state add column armor_id int references public.gear (id);

create function public.buy_gear(p_id int) returns public.player_state
language plpgsql security definer set search_path = '' as $$
declare s public.player_state; g public.gear;
begin
  s := private.sync_state();
  select * into g from public.gear where id = p_id;
  if not found then raise exception 'الحاجة دي مش في الورشة.'; end if;
  if s.level < g.min_level then raise exception 'دي بتتفتح في مستوى %.', g.min_level; end if;
  if exists (select 1 from public.player_gear where player_id = s.player_id and gear_id = g.id) then raise exception 'معاك دي بالفعل.'; end if;
  if s.cash < g.price then raise exception 'فلوسك مش كفاية.'; end if;
  s.cash := s.cash - g.price;
  if g.kind = 'weapon' then s.weapon_id := g.id; else s.armor_id := g.id; end if;
  insert into public.player_gear (player_id, gear_id) values (s.player_id, g.id);
  update public.player_state set cash = s.cash, weapon_id = s.weapon_id, armor_id = s.armor_id where player_id = s.player_id;
  insert into public.money_log (player_id, reason, amount, balance) values (s.player_id, 'gear:' || g.id, -g.price, s.cash);
  return s;
end $$;

create function public.use_gear(p_id int) returns public.player_state
language plpgsql security definer set search_path = '' as $$
declare s public.player_state; g public.gear;
begin
  s := private.sync_state();
  select * into g from public.gear where id = p_id;
  if not found or not exists (select 1 from public.player_gear where player_id = s.player_id and gear_id = p_id) then
    raise exception 'الحاجة دي مش معاك.';
  end if;
  if g.kind = 'weapon' then s.weapon_id := g.id; else s.armor_id := g.id; end if;
  update public.player_state set weapon_id = s.weapon_id, armor_id = s.armor_id where player_id = s.player_id;
  return s;
end $$;

create or replace function public.rob(p_operation int) returns json
language plpgsql security definer set search_path = '' as $$
declare s public.player_state; o public.operations; chance int; win boolean; gain bigint := 0;
  skill text; mins int; protected boolean; up int := 0; nxt public.levels; td public.round_days; ev public.events_catalog;
  weapon int; armor int;
begin
  s := private.sync_state();
  perform private.assert_free(s);
  select * into o from public.operations where id = p_operation;
  if not found then raise exception 'العملية دي مش موجودة.'; end if;
  td := private.today(s.round_no);
  select * into ev from public.events_catalog where kind = coalesce(td.event, 'normal');
  if o.special and o.id is distinct from td.special_op then raise exception 'السرقة دي مش متاحة النهارده.'; end if;
  if s.level < o.min_level then raise exception 'السرقة دي بتتفتح في مستوى %.', o.min_level; end if;
  if coalesce(td.day, 1) < o.from_day then raise exception 'السرقة دي بتتفتح يوم % في الجولة.', o.from_day; end if;
  if s.energy < o.energy then raise exception 'الطاقة مش كفاية.'; end if;
  select coalesce((select power from public.gear where id = s.weapon_id), 0), coalesce((select power from public.gear where id = s.armor_id), 0)
    into weapon, armor;

  chance := greatest(5, least(100, round((s.skill_arm + s.skill_brain + weapon)::numeric / o.power * 100 * ev.chance_mult)));
  win := random() * 100 < chance;
  if s.energy >= s.max_energy then s.energy_at := now(); end if;
  s.energy := s.energy - o.energy;

  if win then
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
      mins := greatest(1, round(greatest(2, least(45, 5 + greatest(1, round(o.energy * (100 - chance) / 50.0)) * 2))
        * ev.jail_mult * (1 - least(0.4, armor / 500.0))));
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

revoke execute on function public.buy_gear(int), public.use_gear(int) from public, anon;
grant execute on function public.buy_gear(int), public.use_gear(int) to authenticated;
