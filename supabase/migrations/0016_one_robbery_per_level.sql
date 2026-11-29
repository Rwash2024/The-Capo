-- Stages (owner, 2026-11-29): every level opens one or two new robberies, easiest first, and levels get much harder.
-- Was: 5 levels, each opening a whole district, with targets players passed in minutes once the tank reached 1000.
-- Now: 15 levels. A district opens with its first robbery (black market 2, port 3, towers 5, desert 6).
-- Respect is 2 per energy point spent on a successful robbery, so the respect targets set the pace. Numbers are provisional.

delete from public.levels;
insert into public.levels (level, name, wins, respect) values
  (1,  'واد جديد',      0,    0),
  (2,  'عيّل الحتة',    80,   1000),
  (3,  'صبي المعلّم',   200,  3000),
  (4,  'صايع الميناء',  400,  6000),
  (5,  'فتوّة الحارة',  650,  10000),
  (6,  'دراع المعلّم',  1000, 16000),
  (7,  'ابن السوق',     1400, 25000),
  (8,  'معلّم صغير',    1900, 36000),
  (9,  'صاحب كلمة',     2500, 50000),
  (10, 'معلّم',         3200, 70000),
  (11, 'تقيل',          4000, 95000),
  (12, 'كبير الحي',     5000, 130000),
  (13, 'عمدة الليل',    6200, 175000),
  (14, 'الريّس الكبير', 7500, 230000),
  (15, 'الكابو',        9000, 300000);

-- which level opens each robbery (by required power, easiest first)
update public.operations o set min_level = v.lvl from (values
  (1, 1), (5, 1), (4, 1),                -- the alley: pickpocket, the kiosk, the delivery bike
  (20, 2), (19, 2), (21, 2),             -- black market opens
  (10, 3), (7, 3), (2, 3),               -- port opens
  (3, 4), (22, 4),
  (6, 5), (17, 5),                       -- towers open
  (8, 6), (28, 6),                       -- desert opens
  (23, 7), (13, 7),
  (9, 8), (14, 8),
  (25, 9), (15, 9),
  (11, 10), (18, 10),
  (26, 11), (24, 11),
  (16, 12), (29, 12),
  (27, 13),
  (12, 14),
  (30, 15),
  (31, 1), (32, 2), (33, 4), (34, 7)     -- today's catch
) v(id, lvl) where o.id = v.id;

-- every player gets the level they really earned under the new targets
update public.player_state s set level = coalesce((select max(l.level) from public.levels l where s.rob_wins >= l.wins and s.respect >= l.respect), 1);
update public.player_state set max_coupons = 300 + (level - 1) * 20;

-- the mentor no longer promises the towers at level 4
update public.missions set story = 'أنا علّمتك اللي أعرفه في الحارة. اللي جاي محتاج حد أكبر مني. اطلع مستوى 4، وهتلاقي شغل أتقل وفلوس أكتر مستنياك.'
  where id = 12;
