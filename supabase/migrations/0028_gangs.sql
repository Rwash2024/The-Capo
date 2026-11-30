-- The gang, part 1 (owner, 2026-11-30, docs/design/gang.md): create, join, leave, roles, the vault with its record,
-- and the gang ranking. Clients get no table access at all: everything is read and changed through the functions here.
-- The name and emblem stay between rounds; the vault starts every round empty.

create table public.gangs (
  id bigint generated always as identity primary key,
  name text not null,
  icon text not null check (icon in ('crown','flame','shield','swords','skull','anchor','star','zap')),
  color text not null check (color in ('brass','blood','green','blue','purple','sand')),
  vault bigint not null default 0 check (vault >= 0),
  round_no int not null references public.rounds (no),
  created_at timestamptz not null default now()
);
create unique index gangs_name_key on public.gangs (lower(name));

-- the primary key keeps a player in one gang at most
create table public.gang_members (
  player_id uuid primary key references public.profiles (id) on delete cascade,
  gang_id bigint not null references public.gangs (id) on delete cascade,
  role text not null check (role in ('boss','right','member')),
  joined_at timestamptz not null default now()
);
create index gang_members_gang on public.gang_members (gang_id);
create unique index gang_one_boss on public.gang_members (gang_id) where role = 'boss';
create unique index gang_one_right on public.gang_members (gang_id) where role = 'right';

-- 'ask': the player asked to join. 'invite': the gang asked the player
create table public.gang_requests (
  gang_id bigint not null references public.gangs (id) on delete cascade,
  player_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('ask','invite')),
  created_at timestamptz not null default now(),
  primary key (gang_id, player_id)
);
create index gang_requests_player on public.gang_requests (player_id);

create table public.gang_log (
  id bigint generated always as identity primary key,
  gang_id bigint not null references public.gangs (id) on delete cascade,
  player_id uuid references public.profiles (id) on delete set null,
  action text not null,
  amount bigint not null default 0,
  created_at timestamptz not null default now()
);
create index gang_log_gang on public.gang_log (gang_id, id desc);

-- after leaving or being thrown out: one real day before joining or creating again
create table public.gang_cooldown (
  player_id uuid primary key references public.profiles (id) on delete cascade,
  until timestamptz not null
);

alter table public.gangs enable row level security;
alter table public.gang_members enable row level security;
alter table public.gang_requests enable row level security;
alter table public.gang_log enable row level security;
alter table public.gang_cooldown enable row level security;
revoke all on public.gangs, public.gang_members, public.gang_requests, public.gang_log, public.gang_cooldown from anon, authenticated;

-- ---------- helpers ----------
create function private.round_now() returns int
language sql security definer stable set search_path = '' as $$
  select max(no) from public.rounds where starts_at <= now()
$$;

-- 15 members, one more for every 10 charisma of the boss, never above 25
create function private.gang_cap(p_gang bigint) returns int
language sql security definer stable set search_path = '' as $$
  select least(25, 15 + coalesce((select s.skill_charisma / 10 from public.gang_members m
    join public.player_state s on s.player_id = m.player_id where m.gang_id = p_gang and m.role = 'boss'), 0))
$$;

create function private.gang_note(p_gang bigint, p_player uuid, p_action text, p_amount bigint default 0) returns void
language sql security definer set search_path = '' as $$
  insert into public.gang_log (gang_id, player_id, action, amount) values (p_gang, p_player, p_action, p_amount)
$$;

-- locks the gang for the rest of the call, emptying the vault first if it is left over from an older round
create function private.lock_gang(p_gang bigint) returns public.gangs
language plpgsql security definer set search_path = '' as $$
declare g public.gangs; r int := private.round_now();
begin
  select * into g from public.gangs where id = p_gang for update;
  if not found then raise exception 'الشلّة دي مش موجودة.'; end if;
  if g.round_no < r then
    update public.gangs set vault = 0, round_no = r where id = g.id returning * into g;
  end if;
  return g;
end $$;

-- the caller's membership, with their gang locked
create function private.my_seat() returns public.gang_members
language plpgsql security definer set search_path = '' as $$
declare m public.gang_members; g bigint;
begin
  if auth.uid() is null then raise exception 'سجّل دخولك الأول.'; end if;
  select gang_id into g from public.gang_members where player_id = auth.uid();
  if g is null then raise exception 'انت مش في شلّة.'; end if;
  perform private.lock_gang(g);
  select * into m from public.gang_members where player_id = auth.uid() and gang_id = g;
  if not found then raise exception 'انت مش في الشلّة دي.'; end if;
  return m;
end $$;

create function private.player_by_name(p_name text) returns uuid
language plpgsql security definer stable set search_path = '' as $$
declare id uuid;
begin
  select p.id into id from public.profiles p where lower(p.name) = lower(btrim(p_name));
  if id is null then raise exception 'مفيش لاعب بالاسم ده.'; end if;
  return id;
end $$;

create function private.assert_can_join(p_player uuid, p_self boolean) returns void
language plpgsql security definer stable set search_path = '' as $$
begin
  if exists (select 1 from public.gang_members where player_id = p_player) then
    raise exception '%', case when p_self then 'انت في شلّة بالفعل.' else 'اللاعب ده في شلّة بالفعل.' end;
  end if;
  if exists (select 1 from public.gang_cooldown where player_id = p_player and until > now()) then
    raise exception '%', case when p_self then 'لسه خارج من شلّة. استنى يوم قبل ما تدخل تانية.' else 'اللاعب ده لسه خارج من شلّة. جرّب بعدين.' end;
  end if;
end $$;

-- the only way into a gang after it exists
create function private.gang_add(p_gang bigint, p_player uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from public.gang_members where gang_id = p_gang) >= private.gang_cap(p_gang) then
    raise exception 'الشلّة مليانة.';
  end if;
  insert into public.gang_members (player_id, gang_id, role) values (p_player, p_gang, 'member');
  delete from public.gang_requests where player_id = p_player;
  perform private.gang_note(p_gang, p_player, 'join');
end $$;

create function private.gang_remove(p_gang bigint, p_player uuid, p_action text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.gang_members where gang_id = p_gang and player_id = p_player;
  insert into public.gang_cooldown (player_id, until) values (p_player, now() + interval '1 day')
    on conflict (player_id) do update set until = excluded.until;
  perform private.gang_note(p_gang, p_player, p_action);
end $$;

-- ---------- reading ----------
create function public.gangs_list()
returns table (id bigint, name text, icon text, color text, boss text, members int, cap int, respect bigint, asked boolean, invited boolean)
language sql security definer stable set search_path = '' as $$
  select g.id, g.name, g.icon, g.color,
    (select p.name from public.gang_members m join public.profiles p on p.id = m.player_id where m.gang_id = g.id and m.role = 'boss'),
    (select count(*)::int from public.gang_members m where m.gang_id = g.id),
    private.gang_cap(g.id),
    (select coalesce(sum(s.respect), 0)::bigint from public.gang_members m join public.player_state s on s.player_id = m.player_id
      where m.gang_id = g.id and s.round_no = private.round_now()),
    exists (select 1 from public.gang_requests q where q.gang_id = g.id and q.player_id = auth.uid() and q.kind = 'ask'),
    exists (select 1 from public.gang_requests q where q.gang_id = g.id and q.player_id = auth.uid() and q.kind = 'invite')
  from public.gangs g
  where auth.uid() is not null
  order by 8 desc, g.created_at
  limit 100
$$;

-- everything the caller may see about their own gang; null gang when they have none
create function public.my_gang() returns json
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); m public.gang_members; g public.gangs;
begin
  if uid is null then raise exception 'سجّل دخولك الأول.'; end if;
  select * into m from public.gang_members where player_id = uid;
  if not found then
    return json_build_object('gang', null, 'wait_until', (select until from public.gang_cooldown where player_id = uid and until > now()));
  end if;
  g := private.lock_gang(m.gang_id);
  return json_build_object(
    'gang', json_build_object('id', g.id, 'name', g.name, 'icon', g.icon, 'color', g.color, 'vault', g.vault, 'cap', private.gang_cap(g.id)),
    'role', m.role,
    'members', (select json_agg(json_build_object('name', p.name, 'class', p.class, 'female', p.female, 'avatar', p.avatar,
        'country', p.country, 'name_effect', p.name_effect, 'role', x.role, 'level', s.level, 'respect', s.respect,
        'online', s.last_seen > now() - interval '3 minutes')
        order by array_position(array['boss','right','member'], x.role), s.respect desc)
      from public.gang_members x join public.profiles p on p.id = x.player_id join public.player_state s on s.player_id = x.player_id
      where x.gang_id = g.id),
    'log', (select coalesce(json_agg(json_build_object('action', l.action, 'amount', l.amount, 'name', p.name, 'at', l.created_at) order by l.id desc), '[]')
      from (select * from public.gang_log where gang_id = g.id order by id desc limit 30) l left join public.profiles p on p.id = l.player_id),
    'asks', case when m.role = 'member' then '[]'::json else
      (select coalesce(json_agg(json_build_object('name', p.name, 'level', s.level, 'respect', s.respect) order by q.created_at), '[]')
       from public.gang_requests q join public.profiles p on p.id = q.player_id join public.player_state s on s.player_id = q.player_id
       where q.gang_id = g.id and q.kind = 'ask') end);
end $$;

-- ---------- creating and joining ----------
create function public.create_gang(p_name text, p_icon text, p_color text) returns public.player_state
language plpgsql security definer set search_path = '' as $$
declare s public.player_state; nm text := btrim(p_name); g bigint;
begin
  s := private.sync_state();
  perform private.assert_free(s);
  perform private.assert_can_join(s.player_id, true);
  if s.level < 5 then raise exception 'إنشاء الشلّة من مستوى 5.'; end if;
  if s.cash < 10000 then raise exception 'محتاج 10,000$ في إيدك.'; end if;
  if nm is null or char_length(nm) < 3 or char_length(nm) > 20 or nm !~ '^[ء-ْA-Za-z0-9_ ]+$' or nm ~ '  ' then
    raise exception 'اسم الشلّة من 3 لـ 20 حرف: عربي أو إنجليزي وأرقام و _ بس.';
  end if;
  if exists (select 1 from public.gangs where lower(name) = lower(nm)) then raise exception 'الاسم ده محجوز، جرّب غيره.'; end if;
  insert into public.gangs (name, icon, color, round_no) values (nm, p_icon, p_color, private.round_now()) returning id into g;
  insert into public.gang_members (player_id, gang_id, role) values (s.player_id, g, 'boss');
  delete from public.gang_requests where player_id = s.player_id;
  perform private.gang_note(g, s.player_id, 'create');
  s.cash := s.cash - 10000;
  update public.player_state set cash = s.cash where player_id = s.player_id;
  insert into public.money_log (player_id, reason, amount, balance) values (s.player_id, 'gang_create', -10000, s.cash);
  return s;
end $$;

create function public.ask_gang(p_gang bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null or not exists (select 1 from public.player_state where player_id = uid) then raise exception 'سجّل دخولك الأول.'; end if;
  perform private.assert_can_join(uid, true);
  perform private.lock_gang(p_gang);
  -- already invited: asking is the same as saying yes
  if exists (select 1 from public.gang_requests where gang_id = p_gang and player_id = uid and kind = 'invite') then
    perform private.gang_add(p_gang, uid);
    return;
  end if;
  if (select count(*) from public.gang_requests where player_id = uid and kind = 'ask') >= 3 then
    raise exception 'عندك 3 طلبات مستنية. الغي واحد الأول.';
  end if;
  insert into public.gang_requests (gang_id, player_id, kind) values (p_gang, uid, 'ask') on conflict do nothing;
end $$;

-- the player takes back an ask, or turns down an invitation
create function public.drop_request(p_gang bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'سجّل دخولك الأول.'; end if;
  delete from public.gang_requests where gang_id = p_gang and player_id = auth.uid();
end $$;

create function public.accept_invite(p_gang bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'سجّل دخولك الأول.'; end if;
  perform private.assert_can_join(uid, true);
  perform private.lock_gang(p_gang);
  if not exists (select 1 from public.gang_requests where gang_id = p_gang and player_id = uid and kind = 'invite') then
    raise exception 'الدعوة دي مبقتش موجودة.';
  end if;
  perform private.gang_add(p_gang, uid);
end $$;

create function public.invite_to_gang(p_name text) returns void
language plpgsql security definer set search_path = '' as $$
declare m public.gang_members; who uuid;
begin
  m := private.my_seat();
  if m.role = 'member' then raise exception 'الدعوة للريس والدراع اليمين بس.'; end if;
  who := private.player_by_name(p_name);
  perform private.assert_can_join(who, false);
  if exists (select 1 from public.gang_requests where gang_id = m.gang_id and player_id = who and kind = 'ask') then
    perform private.gang_add(m.gang_id, who);
    return;
  end if;
  if (select count(*) from public.gang_requests where gang_id = m.gang_id and kind = 'invite') >= 20 then
    raise exception 'عندكم 20 دعوة مستنية. استنوا حد يرد.';
  end if;
  insert into public.gang_requests (gang_id, player_id, kind) values (m.gang_id, who, 'invite') on conflict do nothing;
end $$;

create function public.answer_ask(p_name text, p_yes boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare m public.gang_members; who uuid;
begin
  m := private.my_seat();
  if m.role = 'member' then raise exception 'قبول الطلبات للريس والدراع اليمين بس.'; end if;
  who := private.player_by_name(p_name);
  if not exists (select 1 from public.gang_requests where gang_id = m.gang_id and player_id = who and kind = 'ask') then
    raise exception 'الطلب ده مبقاش موجود.';
  end if;
  if not p_yes then
    delete from public.gang_requests where gang_id = m.gang_id and player_id = who;
    return;
  end if;
  perform private.assert_can_join(who, false);
  perform private.gang_add(m.gang_id, who);
end $$;

-- ---------- leaving, throwing out, roles, closing ----------
-- A leaving boss hands over to the right hand, else to the oldest member. The last one out closes the gang.
create function public.leave_gang() returns void
language plpgsql security definer set search_path = '' as $$
declare m public.gang_members; heir uuid;
begin
  m := private.my_seat();
  select player_id into heir from public.gang_members where gang_id = m.gang_id and player_id <> m.player_id
    order by (role = 'right') desc, joined_at, player_id limit 1;
  if heir is null and (select vault from public.gangs where id = m.gang_id) > 0 then
    raise exception 'اسحب فلوس الخزنة الأول، علشان انت آخر واحد والشلّة هتتقفل.';
  end if;
  perform private.gang_remove(m.gang_id, m.player_id, 'leave');
  if heir is null then
    delete from public.gangs where id = m.gang_id;
  elsif m.role = 'boss' then
    update public.gang_members set role = 'boss' where player_id = heir;
    perform private.gang_note(m.gang_id, heir, 'boss');
  end if;
end $$;

create function public.kick_member(p_name text) returns void
language plpgsql security definer set search_path = '' as $$
declare m public.gang_members; who uuid;
begin
  m := private.my_seat();
  if m.role <> 'boss' then raise exception 'الطرد للريس بس.'; end if;
  who := private.player_by_name(p_name);
  if who = m.player_id then raise exception 'مينفعش تطرد نفسك.'; end if;
  if not exists (select 1 from public.gang_members where gang_id = m.gang_id and player_id = who) then
    raise exception 'اللاعب ده مش في شلّتك.';
  end if;
  perform private.gang_remove(m.gang_id, who, 'kick');
end $$;

-- make someone the right hand (there is only one), or back to a member
create function public.set_right_hand(p_name text, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare m public.gang_members; who uuid;
begin
  m := private.my_seat();
  if m.role <> 'boss' then raise exception 'تعيين الدراع اليمين للريس بس.'; end if;
  who := private.player_by_name(p_name);
  if who = m.player_id or not exists (select 1 from public.gang_members where gang_id = m.gang_id and player_id = who) then
    raise exception 'اختار عضو من شلّتك.';
  end if;
  if p_on then
    update public.gang_members set role = 'member' where gang_id = m.gang_id and role = 'right';
  end if;
  update public.gang_members set role = case when p_on then 'right' else 'member' end where player_id = who;
  perform private.gang_note(m.gang_id, who, case when p_on then 'right' else 'member' end);
end $$;

-- the boss closes the gang. The vault has to be empty first, so no money disappears by mistake
create function public.close_gang() returns void
language plpgsql security definer set search_path = '' as $$
declare m public.gang_members;
begin
  m := private.my_seat();
  if m.role <> 'boss' then raise exception 'حل الشلّة للريس بس.'; end if;
  if (select vault from public.gangs where id = m.gang_id) > 0 then raise exception 'اسحب فلوس الخزنة الأول.'; end if;
  perform private.gang_remove(m.gang_id, m.player_id, 'leave');
  delete from public.gangs where id = m.gang_id;
end $$;

-- ---------- the vault ----------
-- p_amount > 0 donates from the cash in hand (any member); p_amount < 0 withdraws to it (the boss only)
create function public.gang_money(p_amount bigint) returns public.player_state
language plpgsql security definer set search_path = '' as $$
declare s public.player_state; m public.gang_members; v bigint;
begin
  s := private.sync_state();
  if exists (select 1 from public.rounds r where r.no = s.round_no and now() >= r.ends_at) then
    raise exception 'الجولة خلصت. استنى الجولة الجاية.';
  end if;
  if p_amount is null or p_amount = 0 then raise exception 'اكتب المبلغ.'; end if;
  m := private.my_seat();
  select vault into v from public.gangs where id = m.gang_id;
  if p_amount > 0 then
    if s.cash < p_amount then raise exception 'فلوسك مش كفاية.'; end if;
  else
    if m.role <> 'boss' then raise exception 'السحب من الخزنة للريس بس.'; end if;
    if v < -p_amount then raise exception 'الخزنة مفيهاش المبلغ ده.'; end if;
  end if;
  s.cash := s.cash - p_amount;
  update public.gangs set vault = v + p_amount where id = m.gang_id;
  update public.player_state set cash = s.cash where player_id = s.player_id;
  insert into public.money_log (player_id, reason, amount, balance)
    values (s.player_id, case when p_amount > 0 then 'gang_donate' else 'gang_withdraw' end, -p_amount, s.cash);
  perform private.gang_note(m.gang_id, s.player_id, case when p_amount > 0 then 'donate' else 'withdraw' end, abs(p_amount));
  return s;
end $$;

-- ---------- the players page shows each player's gang (one more column; older screens ignore it) ----------
drop function public.leaderboard();
create function public.leaderboard()
returns table (name text, class text, female boolean, level int, respect int, country text, online boolean, name_effect text, badges int, achievements int, medals int, avatar text, gang text)
language sql security definer stable set search_path = '' as $$
  select p.name, p.class, p.female, s.level, s.respect, p.country, s.last_seen > now() - interval '3 minutes', p.name_effect,
    (select count(*)::int from public.day_heroes h where h.player_id = p.id and h.round_no = s.round_no),
    (select count(*)::int from public.player_achievements a where a.player_id = p.id),
    (select count(*)::int from public.medals m where m.player_id = p.id),
    p.avatar,
    (select g.name from public.gang_members x join public.gangs g on g.id = x.gang_id where x.player_id = p.id)
  from public.player_state s join public.profiles p on p.id = s.player_id
  where auth.uid() is not null
    and s.round_no = (select max(r.no) from public.rounds r where r.starts_at <= now())
  order by s.respect desc, p.created_at
  limit 100
$$;

revoke execute on function private.round_now(), private.gang_cap(bigint), private.gang_note(bigint, uuid, text, bigint),
  private.lock_gang(bigint), private.my_seat(), private.player_by_name(text), private.assert_can_join(uuid, boolean),
  private.gang_add(bigint, uuid), private.gang_remove(bigint, uuid, text) from public, anon, authenticated;
revoke execute on function public.gangs_list(), public.my_gang(), public.create_gang(text, text, text), public.ask_gang(bigint),
  public.drop_request(bigint), public.accept_invite(bigint), public.invite_to_gang(text), public.answer_ask(text, boolean),
  public.leave_gang(), public.kick_member(text), public.set_right_hand(text, boolean), public.close_gang(),
  public.gang_money(bigint), public.leaderboard() from public, anon;
grant execute on function public.gangs_list(), public.my_gang(), public.create_gang(text, text, text), public.ask_gang(bigint),
  public.drop_request(bigint), public.accept_invite(bigint), public.invite_to_gang(text), public.answer_ask(text, boolean),
  public.leave_gang(), public.kick_member(text), public.set_right_hand(text, boolean), public.close_gang(),
  public.gang_money(bigint), public.leaderboard() to authenticated;
