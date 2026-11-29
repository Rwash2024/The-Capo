-- Owner, 2026-11-29: respect is THE condition for a level (like the old game), and many more robberies.
-- 1. Levels need respect only (the robbery count is dropped).
-- 2. 15 new robberies written for this game: 45 regular ones in all, three per level from 1 to 15.
-- 3. The biggest ones also open on a day of the round (game days, 6 hours each), so the round has stages too.
-- Numbers are provisional.

update public.levels set wins = 0;

alter table public.operations add column from_day int not null default 1;

insert into public.operations (id, district, name, energy, power, min_level, from_day) values
  (35, 'hara',   'تفريغ مخزن الموبيليا',              9,  68,  4,  1),
  (36, 'port',   'سرقة رافعة شوكة من الرصيف',         10, 80,  5,  1),
  (37, 'black',  'تبديل شنطة في المزاد',               12, 98,  6,  1),
  (38, 'towers', 'لاب توب من الكافيه الفخم',           12, 115, 7,  1),
  (39, 'desert', 'مولّد كهربا من موقع البنا',          15, 135, 8,  1),
  (40, 'port',   'تهريب عربيات في كونتينر',            18, 150, 9,  1),
  (41, 'black',  'خزنة تاجر الدهب',                    20, 190, 10, 1),
  (42, 'towers', 'لوحة من الجاليري',                   22, 230, 11, 1),
  (43, 'desert', 'تحويل شحنة نحاس',                    25, 270, 12, 1),
  (44, 'port',   'تفريغ مركب بضاعة كاملة',             28, 300, 13, 15),
  (45, 'towers', 'شقة رجل الأعمال في الدور الأخير',    30, 340, 13, 20),
  (46, 'black',  'مخزن السوق السودا الكبير',           32, 360, 14, 30),
  (47, 'desert', 'عربية مصفّحة على الطريق الصحراوي',   35, 400, 14, 35),
  (48, 'towers', 'خزنة البنك في البرج',                45, 420, 15, 45),
  (49, 'port',   'شحنة دهب البحر',                     50, 500, 15, 55);

-- the two biggest old ones also wait for their day
update public.operations set from_day = 25 where id = 12;   -- the yacht
update public.operations set from_day = 40 where id = 30;   -- the wolves' boss's safe

-- every player gets the level their respect earns
update public.player_state s set level = coalesce((select max(l.level) from public.levels l where s.respect >= l.respect), 1);
update public.player_state set max_coupons = 300 + (level - 1) * 20;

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
  if s.level < o.min_level then raise exception 'السرقة دي بتتفتح في مستوى %.', o.min_level; end if;
  if coalesce(td.day, 1) < o.from_day then raise exception 'السرقة دي بتتفتح يوم % في الجولة.', o.from_day; end if;
  if s.energy < o.energy then raise exception 'الطاقة مش كفاية.'; end if;

  chance := greatest(5, least(100, round((s.skill_arm + s.skill_brain)::numeric / o.power * 100 * ev.chance_mult)));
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
