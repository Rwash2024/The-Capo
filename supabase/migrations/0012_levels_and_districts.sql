-- Levels 1-5 on the server, and districts that open with the level (owner's priority list, 2026-11-29).
-- A level needs successful robberies AND respect. Levels 6-10 come later, with gear and the gang.
-- Each level up: +20 to the coupon maximum. Numbers are provisional.
--   level 2: 30 wins, 300 respect   -> the black market opens
--   level 3: 80 wins, 900 respect   -> the port opens
--   level 4: 160 wins, 2000 respect -> the towers open
--   level 5: 300 wins, 4500 respect -> the desert opens

alter table public.player_state add column rob_wins int not null default 0;
update public.player_state s set rob_wins = (select count(*) from public.robbery_log l where l.player_id = s.player_id and l.success);

alter table public.operations add column min_level int not null default 1;
update public.operations set min_level = case district
  when 'hara' then 1 when 'black' then 2 when 'port' then 3 when 'towers' then 4 when 'desert' then 5 end;

create table public.levels (
  level int primary key,
  name text not null,
  wins int not null,
  respect int not null
);
alter table public.levels enable row level security;
create policy read_levels on public.levels for select to authenticated using (true);
grant select on public.levels to authenticated;
insert into public.levels values
  (1, 'واد جديد', 0, 0), (2, 'عيّل الحتة', 30, 300), (3, 'صبي المعلّم', 80, 900),
  (4, 'صايع الميناء', 160, 2000), (5, 'فتوّة الحارة', 300, 4500);

-- players who already earned it get their level now
update public.player_state s set level = coalesce((select max(l.level) from public.levels l where s.rob_wins >= l.wins and s.respect >= l.respect), 1);
update public.player_state set max_coupons = 300 + (level - 1) * 20;

create or replace function public.rob(p_operation int) returns json
language plpgsql security definer set search_path = '' as $$
declare s public.player_state; o public.operations; chance int; win boolean; gain bigint := 0;
  skill text; mins int; protected boolean; up int := 0; nxt public.levels;
begin
  s := private.sync_state();
  perform private.assert_free(s);
  select * into o from public.operations where id = p_operation;
  if not found then raise exception 'العملية دي مش موجودة.'; end if;
  if s.level < o.min_level then raise exception 'الحي ده بيتفتح في مستوى %.', o.min_level; end if;
  if s.energy < o.energy then raise exception 'الطاقة مش كفاية.'; end if;

  chance := greatest(5, least(100, round((s.skill_arm + s.skill_brain)::numeric / o.power * 100)));
  win := random() * 100 < chance;
  -- energy refills from this moment if it was full
  if s.energy >= s.max_energy then s.energy_at := now(); end if;
  s.energy := s.energy - o.energy;

  if win then
    gain := round(o.power * o.energy * 3 * (0.8 + random() * 0.4));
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
    -- new players are not jailed in their first 3 days
    select p.created_at > now() - interval '3 days' into protected from public.profiles p where p.id = s.player_id;
    if not protected then
      mins := greatest(2, least(45, 5 + greatest(1, round(o.energy * (100 - chance) / 50.0)) * 2));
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
