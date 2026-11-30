-- A player's own small picture (owner, 2026-11-30). The phone shrinks it before sending; the server limits the size,
-- lets anyone report it, hides it after three reports, and the owner can take any picture down.
-- profiles.avatar is either one of the drawn portraits or 'p/<player id>/<file>.jpg' in the public "avatars" bucket.
alter table public.profiles drop constraint profiles_avatar_check;
alter table public.profiles add constraint profiles_avatar_check check (
  avatar in ('boss', 'hood', 'hat', 'cap', 'sharp', 'pasha') or avatar ~ '^p/[0-9a-f-]{36}/[0-9a-z]{8,40}\.jpg$');
alter table public.profiles add column photo_banned boolean not null default false;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 40960, array['image/jpeg']);

create table public.photo_changes (player_id uuid not null references public.profiles (id) on delete cascade, at timestamptz not null default now());
create index photo_changes_player on public.photo_changes (player_id, at);
create table public.photo_reports (
  reporter_id uuid not null references public.profiles (id) on delete cascade,
  target_id uuid not null references public.profiles (id) on delete cascade,
  photo text not null,
  at timestamptz not null default now(),
  primary key (reporter_id, photo)
);
alter table public.photo_changes enable row level security;
alter table public.photo_reports enable row level security;

-- may this player put one more file in their folder? at most 3 files at a time
create function public.can_upload_photo() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = auth.uid() and not photo_banned)
    and (select count(*) from storage.objects where bucket_id = 'avatars' and name like auth.uid()::text || '/%') < 3
$$;

create policy avatars_add on storage.objects for insert to authenticated with check (
  bucket_id = 'avatars' and name ~ ('^' || auth.uid()::text || '/[0-9a-z]{8,40}\.jpg$') and public.can_upload_photo());
create policy avatars_see_own on storage.objects for select to authenticated using (
  bucket_id = 'avatars' and name like auth.uid()::text || '/%');
create policy avatars_remove_own on storage.objects for delete to authenticated using (
  bucket_id = 'avatars' and name like auth.uid()::text || '/%');

-- use an uploaded file as my picture. 5 changes a day
create function public.set_photo(p_file text) returns text
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); path text; p public.profiles;
begin
  select * into p from public.profiles where id = uid for update;
  if not found then raise exception 'سجّل دخولك الأول.'; end if;
  if p.photo_banned then raise exception 'رفع الصور مقفول على حسابك.'; end if;
  path := uid::text || '/' || coalesce(p_file, '');
  if not exists (select 1 from storage.objects where bucket_id = 'avatars' and name = path) then raise exception 'الصورة مترفعتش. جرّب تاني.'; end if;
  if exists (select 1 from public.photo_reports where photo = 'p/' || path) then raise exception 'ارفع صورة تانية.'; end if;
  if (select count(*) from public.photo_changes where player_id = uid and at > now() - interval '24 hours') >= 5 then
    raise exception 'غيّرت صورتك 5 مرات النهارده. جرّب بكرة.';
  end if;
  insert into public.photo_changes (player_id) values (uid);
  update public.profiles set avatar = 'p/' || path where id = uid;
  return 'p/' || path;
end $$;

-- report someone's uploaded picture. Three different players hide it; the owner reviews the rest
create function public.report_photo(p_name text) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); t public.profiles;
begin
  if uid is null or not exists (select 1 from public.profiles where id = uid) then raise exception 'سجّل دخولك الأول.'; end if;
  select * into t from public.profiles where lower(name) = lower(btrim(p_name)) for update;
  if not found or coalesce(t.avatar, '') not like 'p/%' then raise exception 'مفيش صورة مرفوعة تتبلّغ عنها.'; end if;
  if t.id = uid then raise exception 'دي صورتك انت.'; end if;
  if (select count(*) from public.photo_reports where reporter_id = uid and at > now() - interval '24 hours') >= 10 then
    raise exception 'بلّغت كتير النهارده. جرّب بكرة.';
  end if;
  insert into public.photo_reports (reporter_id, target_id, photo) values (uid, t.id, t.avatar) on conflict do nothing;
  if (select count(*) from public.photo_reports where photo = t.avatar) >= 3 then
    update public.profiles set avatar = null where id = t.id;
  end if;
end $$;

-- for the owner, from the dashboard: hide a player's picture, and optionally stop them uploading again.
-- the file itself is removed from the dashboard (Storage > avatars > the player's folder)
create function private.take_down(p_name text, p_ban boolean default false) returns text
language plpgsql security definer set search_path = '' as $$
declare old text; pid uuid;
begin
  select id, avatar into pid, old from public.profiles where lower(name) = lower(btrim(p_name));
  if pid is null then raise exception 'no player with that name'; end if;
  update public.profiles set avatar = case when avatar like 'p/%' then null else avatar end,
    photo_banned = photo_banned or p_ban where id = pid;
  return old;
end $$;

revoke execute on function public.can_upload_photo(), public.set_photo(text), public.report_photo(text) from public, anon;
grant execute on function public.can_upload_photo(), public.set_photo(text), public.report_photo(text) to authenticated;
revoke execute on function private.take_down(text, boolean) from public, anon, authenticated;
