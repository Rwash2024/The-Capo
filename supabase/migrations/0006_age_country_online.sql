-- Country is public (a flag next to the name). Age is private: only its owner can read it.
-- New parameters have defaults so the game already online keeps working until it is updated.
alter table public.profiles add column country text check (country ~ '^[A-Z]{2}$');
alter table public.player_state add column last_seen timestamptz not null default now();

create table public.player_private (
  player_id uuid primary key references public.profiles (id) on delete cascade,
  birth_year int not null
);
alter table public.player_private enable row level security;
revoke all on public.player_private from anon, authenticated;
grant select on public.player_private to authenticated;
create policy read_own_private on public.player_private for select to authenticated using (player_id = (select auth.uid()));

create function private.save_details(p_id uuid, p_age int, p_country text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_age is null or p_age < 16 or p_age > 99 then raise exception 'اللعبة من سن 16 سنة. اكتب سنك صح.'; end if;
  if p_country is null or p_country !~ '^[A-Z]{2}$' then raise exception 'اختار الدولة.'; end if;
  update public.profiles set country = p_country where id = p_id;
  insert into public.player_private (player_id, birth_year) values (p_id, extract(year from now())::int - p_age)
    on conflict (player_id) do update set birth_year = excluded.birth_year;
end $$;

-- for players made before age and country were asked; works once
create function public.set_details(p_age int, p_country text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not exists (select 1 from public.profiles where id = auth.uid()) then raise exception 'سجّل دخولك الأول.'; end if;
  if exists (select 1 from public.player_private where player_id = auth.uid()) then raise exception 'بياناتك متسجلة بالفعل.'; end if;
  perform private.save_details(auth.uid(), p_age, p_country);
end $$;

drop function public.create_player(text, text, boolean);
create function public.create_player(p_name text, p_class text, p_female boolean default false, p_age int default null, p_country text default null)
returns public.player_state
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); nm text := btrim(p_name); r int; s public.player_state;
begin
  if uid is null then raise exception 'سجّل دخولك الأول.'; end if;
  if exists (select 1 from public.profiles where id = uid) then raise exception 'عندك لاعب بالفعل.'; end if;
  if nm is null or char_length(nm) < 3 or char_length(nm) > 16 or nm !~ '^[ء-ْA-Za-z0-9_ ]+$' or nm ~ '  ' then
    raise exception 'الاسم من 3 لـ 16 حرف: عربي أو إنجليزي وأرقام و _ بس.';
  end if;
  if exists (select 1 from public.profiles where lower(name) = lower(nm)) then raise exception 'الاسم ده محجوز، جرّب غيره.'; end if;
  select no into r from public.rounds where now() >= starts_at and now() < break_until order by no desc limit 1;
  if r is null then raise exception 'مفيش جولة شغالة دلوقتي.'; end if;
  insert into public.profiles (id, name, class, female) values (uid, nm, p_class, coalesce(p_female, false));
  if p_age is not null or p_country is not null then perform private.save_details(uid, p_age, p_country); end if;
  insert into public.player_state (player_id, round_no) values (uid, r) returning * into s;
  insert into public.money_log (player_id, reason, amount, balance) values (uid, 'start', s.cash, s.cash);
  return s;
end $$;

-- every state check also marks the player as online
create or replace function public.my_state() returns public.player_state
language plpgsql security definer set search_path = '' as $$
declare s public.player_state;
begin
  s := private.sync_state();
  update public.player_state set last_seen = now() where player_id = s.player_id returning * into s;
  return s;
end $$;

drop function public.leaderboard();
create function public.leaderboard()
returns table (name text, class text, female boolean, level int, respect int, country text, online boolean)
language sql security definer stable set search_path = '' as $$
  select p.name, p.class, p.female, s.level, s.respect, p.country, s.last_seen > now() - interval '3 minutes'
  from public.player_state s join public.profiles p on p.id = s.player_id
  where auth.uid() is not null
    and s.round_no = (select max(r.no) from public.rounds r where r.starts_at <= now())
  order by s.respect desc, p.created_at
  limit 100
$$;

revoke execute on function private.save_details(uuid, int, text) from public, anon, authenticated;
revoke execute on function public.set_details(int, text), public.create_player(text, text, boolean, int, text), public.leaderboard() from public, anon;
grant execute on function public.set_details(int, text), public.create_player(text, text, boolean, int, text), public.leaderboard() to authenticated;
