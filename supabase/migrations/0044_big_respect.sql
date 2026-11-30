-- Respect in millions, and the level follows respect alone (owner, 2026-11-30): players were close to level 15
-- within days. Every source of respect is ten times bigger and the ladder climbs much faster than that.
-- Everyone in the running round is placed again, so a level can go down once. Numbers are provisional.

create table private.level_backup_0044 as select player_id, round_no, level, respect, max_coupons, fame from public.player_state;

update public.levels l set respect = v.respect, wins = 0, group_jobs = 0, projects = 0
from (values (1,0), (2,10000), (3,40000), (4,100000), (5,250000), (6,500000), (7,1000000), (8,1800000), (9,3000000),
  (10,5000000), (11,7500000), (12,11000000), (13,16000000), (14,23000000), (15,32000000)) as v (level, respect)
where l.level = v.level;

create or replace function private.respect_of(s public.player_state) returns int
language sql stable security definer set search_path = '' as $$
  select least(2000000000,
    (s.skill_arm + s.skill_brain + s.skill_charisma)::bigint * 100
    + (s.cash + s.bank + coalesce(s.invest_amount, 0))::bigint / 100
    + coalesce((select sum(pp.qty * pr.price * (1 + 0.25 * private.upgrade_level(s.player_id, pr.id, s.round_no)))
        from public.player_projects pp join public.projects pr on pr.id = pp.project_id where pp.player_id = s.player_id), 0)::bigint / 20
    + private.breaks(s.player_id, s.round_no)::bigint * 1000
    + s.fame)::int
$$;

-- deeds with others grow the same way
update public.street_heists set respect = respect * 10;

do $p$
declare
  def text;
  edits text[][] := array[
    ['public.run_gang_job()', 'r.respect := r.respect + 40;', 'r.respect := r.respect + 400;'],
    ['public.run_gang_job()', 'fame = fame + 40', 'fame = fame + 400'],
    ['public.pay_mate_bail(text,boolean)', 'gained := 10;', 'gained := 100;']
  ];
begin
  for i in 1 .. array_length(edits, 1) loop
    def := pg_get_functiondef(edits[i][1]::regprocedure);
    if position(edits[i][2] in def) = 0 then raise exception '% is not the expected version (%)', edits[i][1], edits[i][2]; end if;
    execute replace(def, edits[i][2], edits[i][3]);
  end loop;
end $p$;

update public.achievements set need = v.need, note = v.note
from (values (5, 50000, '50,000 احترام'), (6, 500000, '500,000 احترام'), (7, 5000000, '5,000,000 احترام')) as v (id, need, note)
where achievements.id = v.id and achievements.kind = 'respect';

-- the career trigger never lowers a level, so it steps aside for this one placing
alter table public.player_state disable trigger state_career;
update public.player_state set fame = fame * 10;
with fresh as (
  select s.player_id, private.respect_of(s) as respect from public.player_state s
  join public.rounds r on r.no = s.round_no and now() < r.ends_at
), placed as (
  select f.player_id, f.respect, (select max(l.level) from public.levels l where f.respect >= l.respect) as level from fresh f
)
update public.player_state s set respect = p.respect, level = p.level, max_coupons = s.max_coupons + 20 * (p.level - s.level)
from placed p where p.player_id = s.player_id;
alter table public.player_state enable trigger state_career;
