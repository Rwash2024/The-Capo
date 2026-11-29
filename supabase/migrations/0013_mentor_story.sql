-- "The mentor's story" (owner's priority list, 2026-11-29): Al-Moallem Sayed gives a task in parts for levels 1-3.
-- Each part has one goal and a reward in game money, coupons or energy, and opens after the part before it.
-- Text written for this game. Progress counts everything the player did this round (also before the part opened).
-- Goal kinds: rob (successful robberies of one operation), cafe (any cafe order), food_fill ("fill me up" in the
-- restaurant), refill (a full refill), level (reach a level). Numbers are provisional.

create table public.missions (
  id int primary key,
  chapter int not null,          -- opens at this player level
  part int not null,
  title text not null,
  story text not null,           -- what the mentor says
  goal text not null,            -- what to do, shown under the story
  kind text not null check (kind in ('rob', 'cafe', 'food_fill', 'refill', 'level')),
  target int,                    -- operation id for 'rob'
  need int not null,
  reward_cash bigint not null default 0,
  reward_coupons int not null default 0,
  reward_energy int not null default 0,
  unique (chapter, part)
);
alter table public.missions enable row level security;
create policy read_missions on public.missions for select to authenticated using (true);
grant select on public.missions to authenticated;

create table public.mission_claims (
  player_id uuid not null references public.profiles (id) on delete cascade,
  mission_id int not null references public.missions (id),
  claimed_at timestamptz not null default now(),
  primary key (player_id, mission_id)
);
alter table public.mission_claims enable row level security;
create policy read_own_claims on public.mission_claims for select to authenticated using (player_id = (select auth.uid()));
grant select on public.mission_claims to authenticated;

insert into public.missions values
-- chapter 1: first day in the alley
(1, 1, 1, 'إيدك خفيفة؟', 'تعالى يا ابني. الحارة دي ليها عيون في كل شباك، واللي عايز ياكل عيش هنا لازم إيده تبقى خفيفة. السوق زحمة النهارده، ورّيني شغلك.', 'نشل في السوق: 5 مرات ناجحة', 'rob', 1, 5, 1000, 0, 0),
(2, 1, 2, 'كوباية على حسابي', 'برافو. بس اللي بيشتغل من غير ما يشرب حاجة بيقع من طوله. اقعد على القهوة واطلب أي حاجة، وأنا هزوّدك كوبونات.', 'اطلب أي حاجة من القهوة', 'cafe', null, 1, 0, 10, 0),
(3, 1, 3, 'الكشك اللي على الناصية', 'صاحب الكشك بيقفل متأخر وبيعد الإيراد قدام الناس. ده مش راجل، ده دعوة. عدّي عليه كام مرة.', 'خطف إيراد كشك: 10 مرات ناجحة', 'rob', 5, 10, 2500, 0, 50),
(4, 1, 4, 'اسمك بقى بيتقال', 'الناس بدأت تسأل عليك. لما يبقوا يقولوا اسمك من غير ما يسألوا "مين ده؟"، تعالالي.', 'اطلع مستوى 2', 'level', null, 2, 5000, 0, 0),
-- chapter 2: the black market
(5, 2, 1, 'السوق اللي محدش بيتكلم عنه', 'دلوقتي تقدر تدخل السوق السودا. هناك كل حاجة ليها تمن، حتى السكوت. ابدأ صغير: البضاعة اللي معاك بيعها.', 'بيع بضاعة مسروقة: 15 مرة ناجحة', 'rob', 19, 15, 4000, 0, 0),
(6, 2, 2, 'نَفَس طويل', 'الشغل الكبير محتاج طاقة كبيرة. جرّب "الشحن الكامل" مرة من صفحة السرقة، وشوف الفرق بنفسك.', 'اعمل شحن كامل مرة', 'refill', null, 1, 0, 10, 0),
(7, 2, 3, 'تاجر القطع', 'في تاجر قطع غيار فاكر نفسه أذكى واحد في السوق. وريه إن الأذكى منه موجود.', 'نصبة على تاجر قطع غيار: 10 مرات ناجحة', 'rob', 21, 10, 8000, 0, 0),
(8, 2, 4, 'الميناء مستنياك', 'الميناء مش لأي حد. لما تكبر شوية، هوديك هناك بنفسي.', 'اطلع مستوى 3', 'level', null, 3, 15000, 20, 0),
-- chapter 3: the port
(9, 3, 1, 'شنط البحّارة', 'البحّارة بينزلوا تعبانين ومش واخدين بالهم من شنطهم. ابدأ بيهم، وخلي عينك على المراكب.', 'سرقة شنطة بحّار: 20 مرة ناجحة', 'rob', 10, 20, 10000, 0, 0),
(10, 3, 2, 'أكلة معلّمين', 'اللي هيشتغل في الميناء لازم يبقى شبعان. ادخل المطعم ودوس "املا طاقتي" بأكلتك المفضلة.', 'استخدم "املا طاقتي" في المطعم', 'food_fill', null, 1, 0, 0, 100),
(11, 3, 3, 'الكونتينر الصغير', 'في كونتينر بيقعد على الرصيف من غير حراسة كل ليلة. محدش بيسأل فيه... لحد دلوقتي.', 'سرقة كونتينر صغير: 15 مرة ناجحة', 'rob', 7, 15, 20000, 0, 0),
(12, 3, 4, 'كبرت يا واد', 'أنا علّمتك اللي أعرفه في الحارة. اللي جاي محتاج حد أكبر مني. اطلع مستوى 4، والأبراج هتفتحلك بابها.', 'اطلع مستوى 4', 'level', null, 4, 40000, 30, 0);

-- how far the caller is on one mission
create function private.mission_have(uid uuid, m public.missions, lvl int) returns int
language sql stable security definer set search_path = '' as $$
  select case m.kind
    when 'rob' then (select count(*) from public.robbery_log where player_id = uid and operation_id = m.target and success)::int
    when 'cafe' then (select count(*) from public.money_log g join public.menu_items i
        on i.id = substring(g.reason from '^(?:order|fill_up):(\d+)')::int
        where g.player_id = uid and i.venue = 'cafe')::int
    when 'food_fill' then (select count(*) from public.money_log g join public.menu_items i
        on i.id = substring(g.reason from '^fill_up:(\d+)')::int
        where g.player_id = uid and i.venue = 'food')::int
    when 'refill' then (select count(*) from public.money_log where player_id = uid and reason = 'full_refill')::int
    when 'level' then lvl
  end
$$;

-- every mission the caller can see: open chapters only, with progress and whether it is claimed
create function public.my_missions()
returns table (id int, chapter int, part int, have int, claimed boolean)
language sql security definer stable set search_path = '' as $$
  select m.id, m.chapter, m.part, least(m.need, private.mission_have(auth.uid(), m, s.level)),
    exists (select 1 from public.mission_claims c where c.player_id = auth.uid() and c.mission_id = m.id)
  from public.missions m join public.player_state s on s.player_id = auth.uid()
  where m.chapter <= s.level
  order by m.chapter, m.part
$$;

create function public.claim_mission(p_id int) returns json
language plpgsql security definer set search_path = '' as $$
declare s public.player_state; m public.missions;
begin
  s := private.sync_state();
  select * into m from public.missions where id = p_id;
  if not found then raise exception 'المهمة دي مش موجودة.'; end if;
  if m.chapter > s.level then raise exception 'الفصل ده بيتفتح في مستوى %.', m.chapter; end if;
  if exists (select 1 from public.mission_claims where player_id = s.player_id and mission_id = m.id) then
    raise exception 'استلمت الجايزة دي قبل كده.';
  end if;
  if m.part > 1 and not exists (select 1 from public.mission_claims c join public.missions p on p.id = c.mission_id
      where c.player_id = s.player_id and p.chapter = m.chapter and p.part = m.part - 1) then
    raise exception 'خلّص الجزء اللي قبله الأول.';
  end if;
  if private.mission_have(s.player_id, m, s.level) < m.need then raise exception 'لسه مخلصتش المطلوب.'; end if;

  insert into public.mission_claims (player_id, mission_id) values (s.player_id, m.id);
  s.cash := s.cash + m.reward_cash;
  s.coupons := s.coupons + m.reward_coupons;
  s.energy := s.energy + m.reward_energy;
  update public.player_state set cash = s.cash, coupons = s.coupons, energy = s.energy where player_id = s.player_id;
  if m.reward_cash > 0 then
    insert into public.money_log (player_id, reason, amount, balance) values (s.player_id, 'mission:' || m.id, m.reward_cash, s.cash);
  end if;
  return json_build_object('cash', m.reward_cash, 'coupons', m.reward_coupons, 'energy', m.reward_energy, 'state', row_to_json(s));
end $$;

revoke execute on function private.mission_have(uuid, public.missions, int) from public, anon, authenticated;
revoke execute on function public.my_missions(), public.claim_mission(int) from public, anon;
grant execute on function public.my_missions(), public.claim_mission(int) to authenticated;
