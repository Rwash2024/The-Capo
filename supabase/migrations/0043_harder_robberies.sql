-- Robberies get hard again (owner, 2026-11-30): strong players were at 100% on everything.
-- Only the difficulty grows. What a robbery pays stays as it was, now in its own column, because money counts
-- toward respect (0039) and bigger pay would open levels at once. Numbers are provisional.

alter table public.operations add column pay int;
update public.operations set pay = power;
alter table public.operations alter column pay set not null;

-- the hardest regular robbery of each level; the others of that level climb up to it from the level below
with tops (level, top) as (
  values (1, 40), (2, 70), (3, 200), (4, 420), (5, 700), (6, 1100), (7, 1700), (8, 2500), (9, 3500), (10, 4800),
    (11, 6600), (12, 9000), (13, 12000), (14, 16000), (15, 21000)
), ranked as (
  select o.id, o.min_level, row_number() over (partition by o.min_level order by o.pay, o.id) as k,
    count(*) over (partition by o.min_level) as n
  from public.operations o where not o.special
), fresh as (
  select r.id, b.top * power(t.top::numeric / b.top, r.k::numeric / r.n) as p
  from ranked r join tops t on t.level = r.min_level join tops b on b.level = r.min_level - 1
)
update public.operations o set power = case when f.p < 1000 then round(f.p / 5) * 5 else round(f.p / 50) * 50 end
from fresh f where f.id = o.id;

update public.operations set power = case min_level when 2 then 100 when 4 then 500 when 7 then 2000 else power end where special;

do $p$
declare def text := pg_get_functiondef('public.rob(integer)'::regprocedure);
  old text := 'gain := round(o.power * o.energy * 3';
begin
  if position(old in def) = 0 then raise exception 'rob is not the expected version'; end if;
  execute replace(def, old, 'gain := round(o.pay * o.energy * 3');
end $p$;
