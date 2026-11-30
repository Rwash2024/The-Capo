-- Moderators from inside the game (owner, 2026-11-30). They see reports and uploaded pictures, remove or keep them,
-- and close or open uploading for a player. Only the owner appoints them. Nobody here sees email, age or money.
-- Every action is written down with who did it.
create table public.staff (
  player_id uuid primary key references public.profiles (id) on delete cascade,
  role text not null check (role in ('owner', 'mod')),
  added_at timestamptz not null default now()
);
create table public.mod_log (
  id bigint generated always as identity primary key,
  staff_id uuid references public.profiles (id) on delete set null,
  target_id uuid references public.profiles (id) on delete set null,
  action text not null,
  photo text,
  at timestamptz not null default now()
);
alter table public.staff enable row level security;
alter table public.mod_log enable row level security;
alter table public.photo_reports add column handled_at timestamptz;

-- the first account of the game is the owner's
insert into public.staff (player_id, role) select id, 'owner' from public.profiles where no = 1001;

create function public.my_role() returns text
language sql stable security definer set search_path = '' as $$
  select role from public.staff where player_id = auth.uid()
$$;

-- only reports still waiting count towards hiding a picture
do $p$
declare def text := pg_get_functiondef('public.report_photo(text)'::regprocedure);
begin
  if position('where photo = t.avatar) >= 3' in def) = 0 then raise exception 'report_photo is not the expected version'; end if;
  execute replace(def, 'where photo = t.avatar) >= 3', 'where photo = t.avatar and handled_at is null) >= 3');
end $p$;

create function private.assert_staff() returns text
language plpgsql stable security definer set search_path = '' as $$
declare r text;
begin
  select role into r from public.staff where player_id = auth.uid();
  if r is null then raise exception 'الصفحة دي للمشرفين بس.'; end if;
  return r;
end $$;

create function public.mod_board() returns json
language plpgsql security definer set search_path = '' as $$
declare me text := private.assert_staff();
begin
  return json_build_object(
    'role', me,
    'reports', (select coalesce(json_agg(x order by x.reports desc, x.first_at), '[]') from (
        select p.name, r.photo, count(*)::int as reports, min(r.at) as first_at, p.avatar is distinct from r.photo as hidden, p.photo_banned as banned
        from public.photo_reports r join public.profiles p on p.id = r.target_id
        where r.handled_at is null group by p.name, p.avatar, p.photo_banned, r.photo limit 50) x),
    'photos', (select coalesce(json_agg(json_build_object('name', p.name, 'photo', p.avatar, 'banned', p.photo_banned)
        order by (select max(c.at) from public.photo_changes c where c.player_id = p.id) desc nulls last), '[]')
      from (select * from public.profiles where avatar like 'p/%' limit 60) p),
    'banned', (select coalesce(json_agg(p.name order by p.name), '[]') from public.profiles p where p.photo_banned),
    'staff', case when me = 'owner' then (select coalesce(json_agg(json_build_object('name', p.name, 'role', s.role) order by s.added_at), '[]')
      from public.staff s join public.profiles p on p.id = s.player_id) end,
    'log', (select coalesce(json_agg(json_build_object('by', b.name, 'target', t.name, 'action', l.action, 'at', l.at) order by l.id desc), '[]')
      from (select * from public.mod_log order by id desc limit 30) l
      left join public.profiles b on b.id = l.staff_id left join public.profiles t on t.id = l.target_id));
end $$;

-- p_action: remove (the picture), ban (remove and close uploading), keep (the reports were wrong)
create function public.mod_review(p_photo text, p_action text) returns json
language plpgsql security definer set search_path = '' as $$
declare me text := private.assert_staff(); uid uuid := auth.uid(); t public.profiles; target uuid;
begin
  if p_action not in ('remove', 'ban', 'keep') or p_action is null then raise exception 'الإجراء ده مش موجود.'; end if;
  select target_id into target from public.photo_reports where photo = p_photo limit 1;
  if target is null then select id into target from public.profiles where avatar = p_photo; end if;
  if target is null then raise exception 'الصورة دي مش موجودة.'; end if;
  select * into t from public.profiles where id = target for update;
  if me <> 'owner' and target <> uid and exists (select 1 from public.staff where player_id = target) then
    raise exception 'صور المشرفين وصاحب اللعبة المالك بس اللي يراجعها.';
  end if;
  if me <> 'owner' and target = uid then raise exception 'مينفعش تراجع صورتك انت.'; end if;

  if p_action = 'keep' then
    -- a picture hidden by the reports comes back, unless the player picked another since
    update public.profiles set avatar = p_photo where id = target and avatar is null and not photo_banned
      and exists (select 1 from storage.objects where bucket_id = 'avatars' and 'p/' || name = p_photo);
  else
    update public.profiles set avatar = case when avatar = p_photo then null else avatar end,
      photo_banned = photo_banned or p_action = 'ban' where id = target;
  end if;
  update public.photo_reports set handled_at = now() where photo = p_photo and handled_at is null;
  insert into public.mod_log (staff_id, target_id, action, photo) values (uid, target, p_action, p_photo);
  return json_build_object('name', t.name);
end $$;

create function public.mod_unban(p_name text) returns void
language plpgsql security definer set search_path = '' as $$
declare me text := private.assert_staff(); target uuid;
begin
  update public.profiles set photo_banned = false where lower(name) = lower(btrim(p_name)) and photo_banned returning id into target;
  if target is null then raise exception 'الرفع مش مقفول على اللاعب ده.'; end if;
  insert into public.mod_log (staff_id, target_id, action) values (auth.uid(), target, 'unban');
end $$;

create function public.mod_set(p_name text, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare target uuid;
begin
  if private.assert_staff() <> 'owner' then raise exception 'تعيين المشرفين لصاحب اللعبة بس.'; end if;
  select id into target from public.profiles where lower(name) = lower(btrim(p_name));
  if target is null then raise exception 'مفيش لاعب بالاسم ده.'; end if;
  if exists (select 1 from public.staff where player_id = target and role = 'owner') then raise exception 'ده صاحب اللعبة.'; end if;
  if coalesce(p_on, false) then
    insert into public.staff (player_id, role) values (target, 'mod') on conflict do nothing;
  else
    delete from public.staff where player_id = target;
  end if;
  insert into public.mod_log (staff_id, target_id, action) values (auth.uid(), target, case when p_on then 'mod_add' else 'mod_remove' end);
end $$;

-- staff may delete an uploaded file once its picture was removed (needed to list it first)
create function public.is_staff() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.staff where player_id = auth.uid())
$$;
create function public.photo_removed(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.mod_log where photo = 'p/' || p_name and action in ('remove', 'ban'))
    and not exists (select 1 from public.profiles where avatar = 'p/' || p_name)
$$;
create policy avatars_staff_see on storage.objects for select to authenticated using (bucket_id = 'avatars' and public.is_staff());
create policy avatars_staff_remove on storage.objects for delete to authenticated using (
  bucket_id = 'avatars' and public.is_staff() and public.photo_removed(name));

revoke execute on function private.assert_staff() from public, anon, authenticated;
revoke execute on function public.my_role(), public.mod_board(), public.mod_review(text, text), public.mod_unban(text),
  public.mod_set(text, boolean), public.is_staff(), public.photo_removed(text) from public, anon;
grant execute on function public.my_role(), public.mod_board(), public.mod_review(text, text), public.mod_unban(text),
  public.mod_set(text, boolean), public.is_staff(), public.photo_removed(text) to authenticated;
