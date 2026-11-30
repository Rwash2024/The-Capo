-- A level asks for solo robberies again, next to respect (owner, 2026-11-30): money alone should not climb.
-- A level already reached is kept. Group robberies wait until there is a computer crew to do them with.
-- Numbers are provisional.
update public.levels l set wins = v.wins
from (values (2,100), (3,200), (4,350), (5,500), (6,700), (7,900), (8,1150), (9,1450), (10,1800), (11,2150), (12,2550),
  (13,3000), (14,3500), (15,4000)) as v (level, wins)
where l.level = v.level;

-- anyone whose numbers now allow it is looked at again
update public.player_state set fame = fame;
