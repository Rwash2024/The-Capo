-- The settings page (owner, 2026-11-29): account details, one rename a round, a short intro, a privacy switch,
-- and starting over once a round.
alter table public.profiles add column bio text check (char_length(bio) <= 160);
alter table public.profiles add column hide_visits boolean not null default false;  -- don't list me in others' visitor logs
alter table public.profiles add column renamed_round int;
alter table public.profiles add column reset_round int;

create function public.update_account(p_female boolean, p_age int, p_country text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not exists (select 1 from public.profiles where id = auth.uid()) then raise exception 'سجّل دخولك الأول.'; end if;
  perform private.save_details(auth.uid(), p_age, p_country);
  update public.profiles set female = coalesce(p_female, female) where id = auth.uid();
end $$;

create function public.rename_player(p_name text) returns void
language plpgsql security definer set search_path = '' as $$
declare nm text := btrim(p_name); r int; p public.profiles;
begin
  select * into p from public.profiles where id = auth.uid() for update;
  if not found then raise exception 'سجّل دخولك الأول.'; end if;
  select round_no into r from public.player_state where player_id = p.id;
  if p.renamed_round = r then raise exception 'غيّرت اسمك مرة في الجولة دي.'; end if;
  if nm is null or char_length(nm) < 3 or char_length(nm) > 16 or nm !~ '^[ء-ْA-Za-z0-9_ ]+$' or nm ~ '  ' then
    raise exception 'الاسم من 3 لـ 16 حرف: عربي أو إنجليزي وأرقام و _ بس.';
  end if;
  if exists (select 1 from public.profiles where lower(name) = lower(nm) and id <> p.id) then raise exception 'الاسم ده محجوز، جرّب غيره.'; end if;
  if nm = p.name then raise exception 'ده اسمك دلوقتي.'; end if;
  update public.profiles set name = nm, renamed_round = r where id = p.id;
end $$;

create function public.set_bio(p_bio text) returns void
language plpgsql security definer set search_path = '' as $$
declare t text := nullif(btrim(coalesce(p_bio, '')), '');
begin
  if auth.uid() is null then raise exception 'سجّل دخولك الأول.'; end if;
  if char_length(t) > 160 then raise exception 'النبذة 160 حرف على الأكتر.'; end if;
  if t ~* '(https?://|www\.|\.com|\.net)' then raise exception 'ممنوع اللينكات في النبذة.'; end if;
  update public.profiles set bio = t where id = auth.uid();
end $$;

create function public.set_hide_visits(p_hide boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'سجّل دخولك الأول.'; end if;
  update public.profiles set hide_visits = coalesce(p_hide, false) where id = auth.uid();
end $$;

-- start the round over: money, level, skills, gear, projects, goods, missions and logs. Achievements and medals stay
create function public.reset_account() returns public.player_state
language plpgsql security definer set search_path = '' as $$
declare s public.player_state; p public.profiles; uid uuid := auth.uid();
begin
  s := private.sync_state();
  perform private.assert_free(s);
  select * into p from public.profiles where id = uid for update;
  if p.reset_round = s.round_no then raise exception 'عملت إعادة ضبط مرة في الجولة دي.'; end if;
  delete from public.robbery_log where player_id = uid;
  delete from public.money_log where player_id = uid;
  delete from public.mission_claims where player_id = uid;
  delete from public.daily_claims where player_id = uid;
  delete from public.hara_claims where player_id = uid;
  delete from public.player_gear where player_id = uid;
  delete from public.player_projects where player_id = uid;
  delete from public.player_goods where player_id = uid;
  delete from public.player_state where player_id = uid;
  insert into public.player_state (player_id, round_no) values (uid, s.round_no) returning * into s;
  update public.profiles set reset_round = s.round_no where id = uid;
  insert into public.money_log (player_id, reason, amount, balance) values (uid, 'start', s.cash, s.cash);
  return s;
end $$;

-- the profile card carries the intro, and a hidden visitor is not recorded
do $p$
declare def text := pg_get_functiondef('public.player_profile(text)'::regprocedure);
begin
  if position('where exists (select 1 from public.profiles where id = me)' in def) = 0 or position('''name'', p.name,' in def) = 0 then
    raise exception 'player_profile is not the expected version';
  end if;
  def := replace(def, 'where exists (select 1 from public.profiles where id = me)', 'where exists (select 1 from public.profiles where id = me and not hide_visits)');
  def := replace(def, '''name'', p.name,', '''name'', p.name, ''bio'', p.bio,');
  execute def;
end $p$;

revoke execute on function public.update_account(boolean, int, text), public.rename_player(text), public.set_bio(text),
  public.set_hide_visits(boolean), public.reset_account() from public, anon;
grant execute on function public.update_account(boolean, int, text), public.rename_player(text), public.set_bio(text),
  public.set_hide_visits(boolean), public.reset_account() to authenticated;
