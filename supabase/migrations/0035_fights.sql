-- Fights, the hospital and the clinic (owner, 2026-11-30, docs/design/fights.md). Numbers are provisional.

alter table public.player_state add column health_at timestamptz not null default now();
alter table public.player_state add column hospital_until timestamptz;
alter table public.player_state add column safe_until timestamptz;
alter table public.player_state add column venue text check (venue in ('cafe', 'food'));
alter table public.player_state add column venue_at timestamptz;
alter table public.player_state add column attacked boolean not null default false;   -- attacking ends the newcomer's cover

create table public.fight_log (
  id bigint generated always as identity primary key,
  attacker_id uuid not null references public.profiles (id) on delete cascade,
  defender_id uuid references public.profiles (id) on delete cascade,   -- null for a computer opponent
  bot int,
  round_no int not null,
  attacker_won boolean not null,
  broke_defender boolean not null default false,
  broke_attacker boolean not null default false,
  cash_moved bigint not null default 0,
  points_moved int not null default 0,
  at timestamptz not null default now(),
  seen boolean not null default false,
  revenged boolean not null default false
);
create index fight_log_defender on public.fight_log (defender_id, at desc);
create index fight_log_attacker on public.fight_log (attacker_id, at desc);

create table public.bots (id int primary key, name text not null, attack int not null, defense int not null, reward int not null);
insert into public.bots values (1, 'صبي القهوة', 20, 15, 300), (2, 'زبون متعصّب', 80, 60, 1500), (3, 'فتوّة المكان', 300, 220, 6000);

alter table public.fight_log enable row level security;
alter table public.bots enable row level security;
revoke all on public.fight_log, public.bots from anon, authenticated;

-- ordering in the cafe or the restaurant puts the player there for the next 10 minutes
create function private.mark_venue() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v text;
begin
  select venue into v from public.menu_items where id = substring(new.reason from ':(\d+)')::int;
  if v is not null then update public.player_state set venue = v, venue_at = now() where player_id = new.player_id; end if;
  return new;
end $$;
create trigger money_marks_venue after insert on public.money_log for each row
  when (new.reason like 'order:%' or new.reason like 'fill_up:%') execute function private.mark_venue();

-- what time does to a body: out of hospital at 50 health with 10 safe minutes, then one point every 2 minutes
create function private.settle_health(uid uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.player_state; n int; t timestamptz := now();
begin
  select * into s from public.player_state where player_id = uid for update;
  if not found then return; end if;
  if s.hospital_until is not null then
    if s.hospital_until > t then return; end if;
    s.health := greatest(s.health, 50);
    s.health_at := s.hospital_until;
    s.safe_until := greatest(coalesce(s.safe_until, s.hospital_until), s.hospital_until + interval '10 minutes');
    s.hospital_until := null;
  end if;
  n := floor(extract(epoch from t - s.health_at) / 120);
  if n > 0 then
    s.health := least(100, s.health + n);
    s.health_at := s.health_at + n * interval '120 seconds';
  end if;
  update public.player_state set health = s.health, health_at = s.health_at, safe_until = s.safe_until, hospital_until = s.hospital_until
    where player_id = uid;
end $$;

create or replace function private.sync_state() returns public.player_state
language plpgsql security definer set search_path = '' as $$
declare s public.player_state; n int; t timestamptz := now();
begin
  if auth.uid() is null then raise exception 'سجّل دخولك الأول.'; end if;
  perform private.settle_health(auth.uid());
  select * into s from public.player_state where player_id = auth.uid() for update;
  if not found then raise exception 'مفيش لاعب بالحساب ده لسه.'; end if;

  n := floor(extract(epoch from t - s.energy_at) / 180);
  if n > 0 then
    s.energy := greatest(s.energy, least(s.max_energy::bigint, s.energy + n::bigint * 5))::int;
    s.energy_at := s.energy_at + n * interval '180 seconds';
  end if;
  n := floor(extract(epoch from t - s.coupons_at) / 1200);
  if n > 0 then
    s.coupons := greatest(s.coupons, least(s.max_coupons::bigint, s.coupons + n::bigint))::int;
    s.coupons_at := s.coupons_at + n * interval '20 minutes';
  end if;
  n := floor(extract(epoch from t - s.fullness_at) / 120);
  if n > 0 then
    s.fullness := greatest(0, s.fullness - n);
    s.fullness_at := s.fullness_at + n * interval '120 seconds';
  end if;

  update public.player_state set energy = s.energy, energy_at = s.energy_at, coupons = s.coupons,
    coupons_at = s.coupons_at, fullness = s.fullness, fullness_at = s.fullness_at
    where player_id = s.player_id;
  return s;
end $$;

create or replace function private.assert_free(s public.player_state) returns void
language plpgsql set search_path = '' as $$
begin
  if exists (select 1 from public.rounds r where r.no = s.round_no and now() >= r.ends_at) then
    raise exception 'الجولة خلصت. استنى الجولة الجاية.';
  end if;
  if s.jail_until > now() then raise exception 'انت في الحجز دلوقتي.'; end if;
  if s.hospital_until > now() then raise exception 'انت في المستشفى دلوقتي.'; end if;
  if s.asleep_until > now() then raise exception 'نوم من كتر الأكل. استنى لحد الصحيان.'; end if;
end $$;

-- why this player can't be attacked right now; null when they can
create function private.shield(me uuid, who uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare s public.player_state; t public.player_state; born timestamptz;
begin
  select * into s from public.player_state where player_id = me;
  select * into t from public.player_state where player_id = who;
  if t.player_id is null or t.round_no <> s.round_no then return 'اللاعب ده مش في الجولة.'; end if;
  if exists (select 1 from public.gang_members a join public.gang_members b on a.gang_id = b.gang_id where a.player_id = me and b.player_id = who) then
    return 'ده من شلّتك.';
  end if;
  select created_at into born from public.profiles where id = who;
  if born > now() - interval '3 days' and not t.attacked then return 'لسه جديد ومحمي.'; end if;
  if abs(t.level - s.level) > 2 then return 'مستواه بعيد عنك.'; end if;
  if t.hospital_until > now() then return 'في المستشفى.'; end if;
  if t.jail_until > now() then return 'في الحجز.'; end if;
  if t.asleep_until > now() then return 'نايم.'; end if;
  if t.safe_until > now() then return 'محمي دلوقتي.'; end if;
  if (select count(*) from public.fight_log f where f.attacker_id = me and f.defender_id = who and f.broke_defender
        and f.at > now() - interval '24 hours') >= 3 then
    return 'كسرته 3 مرات النهارده، كفاية.';
  end if;
  return null;
end $$;

-- the loser's health reached zero: hospital, and a share of cash and strength goes to the winner.
-- Each repeat by the same winner within a day takes less. Returns what moved
create function private.break_player(loser uuid, winner uuid, out cash bigint, out points int)
language plpgsql security definer set search_path = '' as $$
declare l public.player_state; w public.player_state; factor numeric; a int; b int; c int; times int;
begin
  select * into l from public.player_state where player_id = loser;
  select * into w from public.player_state where player_id = winner;
  select count(*) into times from public.fight_log f where f.round_no = l.round_no and f.at > now() - interval '24 hours'
    and ((f.attacker_id = winner and f.defender_id = loser and f.broke_defender) or (f.attacker_id = loser and f.defender_id = winner and f.broke_attacker));
  factor := 1.0 / (times + 1);
  cash := floor(l.cash * (0.10 + random() * 0.15) * factor);
  a := least(greatest(0, l.skill_arm - 5), round(l.skill_arm * (0.03 + random() * 0.02) * factor))::int;
  b := least(greatest(0, l.skill_brain - 5), round(l.skill_brain * (0.03 + random() * 0.02) * factor))::int;
  c := least(greatest(0, l.skill_charisma - 5), round(l.skill_charisma * (0.03 + random() * 0.02) * factor))::int;
  points := a + b + c;
  update public.player_state set cash = l.cash - break_player.cash, skill_arm = l.skill_arm - a, skill_brain = l.skill_brain - b,
    skill_charisma = l.skill_charisma - c where player_id = loser;
  update public.player_state set cash = w.cash + break_player.cash / 2, skill_arm = w.skill_arm + a / 2,
    skill_brain = w.skill_brain + b / 2, skill_charisma = w.skill_charisma + c / 2 where player_id = winner;
  if cash > 0 then
    insert into public.money_log (player_id, reason, amount, balance) values (loser, 'fight_lost', -break_player.cash, l.cash - break_player.cash);
    insert into public.money_log (player_id, reason, amount, balance) values (winner, 'fight_won', break_player.cash / 2, w.cash + break_player.cash / 2);
  end if;
end $$;

-- sends a player whose health is gone to hospital for 10 to 30 minutes; five breaks in a day buy an extra safe hour
create function private.admit(uid uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare until timestamptz := now() + (10 + floor(random() * 21)) * interval '1 minute';
begin
  update public.player_state set hospital_until = until where player_id = uid and health = 0;
  if (select count(*) from public.fight_log f where f.at > now() - interval '24 hours'
        and ((f.defender_id = uid and f.broke_defender) or (f.attacker_id = uid and f.broke_attacker))) >= 5 then
    update public.player_state set safe_until = until + interval '1 hour' where player_id = uid;
  end if;
end $$;

create function private.fighter(uid uuid, out attack int, out defense int)
language sql security definer stable set search_path = '' as $$
  select (s.skill_arm * 2 + round(coalesce((select power from public.gear where id = s.weapon_id), 0) * (private.perk(s.player_id)).gear_mult))::int,
    (s.skill_arm / 2 + round(coalesce((select power from public.gear where id = s.armor_id), 0) * (private.perk(s.player_id)).gear_mult))::int
  from public.player_state s where s.player_id = uid
$$;

create function private.can_start_fight(s public.player_state) returns void
language plpgsql set search_path = '' as $$
begin
  if s.level < 3 then raise exception 'الخناقة من مستوى 3.'; end if;
  if s.health < 20 then raise exception 'صحتك أقل من 20. ريّح أو روح العيادة.'; end if;
  if s.energy < 25 then raise exception 'محتاج 25 طاقة.'; end if;
end $$;

create function public.fight(p_name text, p_venue text) returns json
language plpgsql security definer set search_path = '' as $$
declare s public.player_state; t public.player_state; who uuid; why text; revenge boolean; chance int; win boolean;
  mine int; theirs int; my_hit int; their_hit int; moved bigint := 0; pts int := 0; broke_t boolean; broke_me boolean; x record; f bigint;
begin
  s := private.sync_state();
  perform private.assert_free(s);
  perform private.can_start_fight(s);
  who := private.player_by_name(p_name);
  if who = s.player_id then raise exception 'مينفعش تتخانق مع نفسك.'; end if;
  perform private.settle_health(who);
  select * into t from public.player_state where player_id = who for update;
  select exists (select 1 from public.fight_log where attacker_id = who and defender_id = s.player_id and not revenged
    and at > now() - interval '1 hour') into revenge;
  if not revenge and not coalesce(t.venue = p_venue and t.venue_at > now() - interval '10 minutes', false) then
    raise exception 'قام من المكان.';
  end if;
  why := private.shield(s.player_id, who);
  if why is not null then raise exception '%', why; end if;
  if t.health < 1 then raise exception 'حالته وحشة دلوقتي.'; end if;

  mine := (private.fighter(s.player_id)).attack;
  theirs := (private.fighter(who)).defense;
  chance := greatest(5, least(95, round(mine::numeric / greatest(1, mine + theirs) * 100)));
  win := random() * 100 < chance;
  my_hit := case when win then 10 + floor(random() * 11) else 45 + floor(random() * 26) end;
  their_hit := case when win then 45 + floor(random() * 26) else 10 + floor(random() * 11) end;

  if s.energy >= s.max_energy then s.energy_at := now(); end if;
  if s.health >= 100 then s.health_at := now(); end if;
  if t.health >= 100 then update public.player_state set health_at = now() where player_id = who; end if;
  update public.player_state set energy = s.energy - 25, energy_at = s.energy_at, attacked = true, safe_until = null,
    health = greatest(0, s.health - my_hit), health_at = s.health_at where player_id = s.player_id;
  update public.player_state set health = greatest(0, t.health - their_hit) where player_id = who;

  broke_t := t.health - their_hit <= 0;
  broke_me := s.health - my_hit <= 0;
  -- only the loser of the fight pays; a winner knocked down to zero just goes to hospital
  if win and broke_t then
    select * into x from private.break_player(who, s.player_id); moved := x.cash; pts := x.points;
  elsif not win and broke_me then
    select * into x from private.break_player(s.player_id, who); moved := x.cash; pts := x.points;
  end if;
  update public.fight_log set revenged = true where attacker_id = who and defender_id = s.player_id and revenge;
  insert into public.fight_log (attacker_id, defender_id, round_no, attacker_won, broke_defender, broke_attacker, cash_moved, points_moved)
    values (s.player_id, who, s.round_no, win, win and broke_t, not win and broke_me, moved, pts) returning id into f;
  perform private.admit(who);
  perform private.admit(s.player_id);

  select * into s from public.player_state where player_id = s.player_id;
  return json_build_object('win', win, 'chance', chance, 'damage', my_hit, 'their_damage', their_hit, 'broke', win and broke_t,
    'broken', not win and broke_me, 'cash', case when win then moved / 2 else moved end, 'points', case when win then pts / 2 else pts end,
    'hospital', s.hospital_until, 'state', row_to_json(s));
end $$;

-- computer opponents, for when nobody is around: health is all that is at stake, and it never drops below 1
create function public.fight_bot(p_bot int) returns json
language plpgsql security definer set search_path = '' as $$
declare s public.player_state; b public.bots; chance int; win boolean; hit int; gain int := 0; mine int; d record;
begin
  s := private.sync_state();
  perform private.assert_free(s);
  perform private.can_start_fight(s);
  select * into b from public.bots where id = p_bot;
  if not found then raise exception 'الخصم ده مش موجود.'; end if;
  select * into d from private.game_day(s.round_no);
  if (select count(*) from public.fight_log where attacker_id = s.player_id and bot is not null and at >= d.starts) >= 10 then
    raise exception 'خلصت خناقاتك مع الخصوم دول النهارده (10).';
  end if;
  mine := (private.fighter(s.player_id)).attack;
  chance := greatest(5, least(95, round(mine::numeric / greatest(1, mine + b.defense) * 100)));
  win := random() * 100 < chance;
  hit := case when win then 10 + floor(random() * 11) else 45 + floor(random() * 26) end;
  if s.energy >= s.max_energy then s.energy_at := now(); end if;
  if s.health >= 100 then s.health_at := now(); end if;
  s.energy := s.energy - 25;
  s.health := greatest(1, s.health - hit);
  if win then
    gain := b.reward;
    s.cash := s.cash + gain;
    insert into public.money_log (player_id, reason, amount, balance) values (s.player_id, 'bot_fight', gain, s.cash);
  end if;
  update public.player_state set energy = s.energy, energy_at = s.energy_at, health = s.health, health_at = s.health_at, cash = s.cash
    where player_id = s.player_id returning * into s;
  insert into public.fight_log (attacker_id, bot, round_no, attacker_won) values (s.player_id, b.id, s.round_no, win);
  return json_build_object('win', win, 'chance', chance, 'damage', hit, 'cash', gain, 'state', row_to_json(s));
end $$;

-- who is sitting in a place, whether they can be taken on, the computer opponents, and what happened to me
create function public.fights(p_venue text) returns json
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); s public.player_state; d record;
begin
  select * into s from public.player_state where player_id = uid;
  if not found then raise exception 'سجّل دخولك الأول.'; end if;
  select * into d from private.game_day(s.round_no);
  return json_build_object(
    'people', (select coalesce(json_agg(json_build_object('name', p.name, 'class', p.class, 'female', p.female, 'avatar', p.avatar,
        'country', p.country, 'level', x.level, 'why', private.shield(uid, x.player_id)) order by x.venue_at desc), '[]')
      from (select * from public.player_state where round_no = s.round_no and venue = p_venue and venue_at > now() - interval '10 minutes'
            and player_id <> uid order by venue_at desc limit 20) x
      join public.profiles p on p.id = x.player_id),
    'attack', (private.fighter(uid)).attack, 'defense', (private.fighter(uid)).defense,
    'bots', (select json_agg(json_build_object('id', b.id, 'name', b.name, 'reward', b.reward,
        'chance', greatest(5, least(95, round((private.fighter(uid)).attack::numeric / greatest(1, (private.fighter(uid)).attack + b.defense) * 100)))) order by b.id)
      from public.bots b),
    'bot_left', greatest(0, 10 - (select count(*) from public.fight_log where attacker_id = uid and bot is not null and at >= d.starts))::int,
    'news', (select coalesce(json_agg(json_build_object('name', p.name, 'won', f.attacker_won, 'broke', f.broke_defender,
        'broke_them', f.broke_attacker, 'cash', f.cash_moved, 'points', f.points_moved, 'at', f.at,
        'revenge', not f.revenged and f.at > now() - interval '1 hour') order by f.id desc), '[]')
      from public.fight_log f join public.profiles p on p.id = f.attacker_id where f.defender_id = uid and not f.seen and f.round_no = s.round_no),
    'skips_left', greatest(0, 2 - (select count(*) from public.wallet_log where player_id = uid and reason = 'skip' and at > now() - interval '24 hours'))::int);
end $$;

create function public.fights_seen() returns void
language sql security definer set search_path = '' as $$
  update public.fight_log set seen = true where defender_id = auth.uid() and not seen
$$;

-- the private clinic, for game money: half the charisma as a discount in percent, up to 35
create function public.clinic(p_full boolean) returns json
language plpgsql security definer set search_path = '' as $$
declare s public.player_state; off numeric; cost bigint; inside boolean;
begin
  s := private.sync_state();
  if exists (select 1 from public.rounds r where r.no = s.round_no and now() >= r.ends_at) then
    raise exception 'الجولة خلصت. استنى الجولة الجاية.';
  end if;
  if s.jail_until > now() then raise exception 'انت في الحجز دلوقتي.'; end if;
  off := least(0.35, s.skill_charisma / 200.0);
  inside := coalesce(s.hospital_until > now(), false);
  if inside then
    if not p_full then raise exception 'وانت في المستشفى ينفعك العلاج الكامل بس.'; end if;
    cost := ceil(ceil(extract(epoch from s.hospital_until - now()) / 60) * 200 * (1 - off));
  else
    if s.health >= 100 then raise exception 'صحتك مليانة.'; end if;
    cost := ceil((case when p_full then (100 - s.health) * 50 else 300 end) * (1 - off));
  end if;
  if s.cash < cost then raise exception 'فلوسك مش كفاية.'; end if;
  s.cash := s.cash - cost;
  if inside then
    s.hospital_until := null;
    s.safe_until := now() + interval '10 minutes';
  end if;
  s.health := case when p_full then 100 else least(100, s.health + 20) end;
  update public.player_state set cash = s.cash, health = s.health, health_at = now(), hospital_until = s.hospital_until, safe_until = s.safe_until
    where player_id = s.player_id returning * into s;
  insert into public.money_log (player_id, reason, amount, balance) values (s.player_id, 'clinic', -cost, s.cash);
  return json_build_object('cost', cost, 'state', row_to_json(s));
end $$;

-- time bought with رصيد: out of jail or hospital now, 5 each, at most twice a day
create function public.skip_wait() returns json
language plpgsql security definer set search_path = '' as $$
declare s public.player_state; b int; from_hospital boolean;
begin
  s := private.sync_state();
  if exists (select 1 from public.rounds r where r.no = s.round_no and now() >= r.ends_at) then
    raise exception 'الجولة خلصت. استنى الجولة الجاية.';
  end if;
  from_hospital := coalesce(s.hospital_until > now(), false);
  if not from_hospital and not coalesce(s.jail_until > now(), false) then raise exception 'انت مش محبوس ولا في المستشفى.'; end if;
  if (select count(*) from public.wallet_log where player_id = s.player_id and reason = 'skip' and at > now() - interval '24 hours') >= 2 then
    raise exception 'استخدمت الخروج بالرصيد مرتين النهارده.';
  end if;
  b := private.wallet_move(s.player_id, -5, 'skip');
  if from_hospital then
    update public.player_state set hospital_until = null, health = greatest(health, 50), health_at = now(), safe_until = now() + interval '10 minutes'
      where player_id = s.player_id returning * into s;
  else
    update public.player_state set jail_until = null where player_id = s.player_id returning * into s;
  end if;
  return json_build_object('balance', b, 'state', row_to_json(s));
end $$;

revoke execute on function private.mark_venue(), private.settle_health(uuid), private.sync_state(), private.assert_free(public.player_state),
  private.shield(uuid, uuid), private.break_player(uuid, uuid), private.admit(uuid), private.fighter(uuid),
  private.can_start_fight(public.player_state) from public, anon, authenticated;
revoke execute on function public.fight(text, text), public.fight_bot(int), public.fights(text), public.fights_seen(), public.clinic(boolean),
  public.skip_wait() from public, anon;
grant execute on function public.fight(text, text), public.fight_bot(int), public.fights(text), public.fights_seen(), public.clinic(boolean),
  public.skip_wait() to authenticated;
