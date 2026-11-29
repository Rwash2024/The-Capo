-- The owner asked for all six new portraits (2026-11-29).
alter table public.profiles drop constraint profiles_avatar_check;
alter table public.profiles add constraint profiles_avatar_check check (avatar in ('boss', 'hood', 'hat', 'cap', 'sharp', 'pasha'));

create or replace function public.set_avatar(p_avatar text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'سجّل دخولك الأول.'; end if;
  if p_avatar is not null and p_avatar not in ('boss', 'hood', 'hat', 'cap', 'sharp', 'pasha') then raise exception 'الصورة دي مش موجودة.'; end if;
  update public.profiles set avatar = p_avatar where id = auth.uid();
end $$;
