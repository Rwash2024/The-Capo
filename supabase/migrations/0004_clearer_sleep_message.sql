create or replace function private.assert_free(s public.player_state) returns void
language plpgsql set search_path = '' as $$
begin
  if exists (select 1 from public.rounds r where r.no = s.round_no and now() >= r.ends_at) then
    raise exception 'الجولة خلصت. استنى الجولة الجاية.';
  end if;
  if s.jail_until > now() then raise exception 'انت في الحجز دلوقتي.'; end if;
  if s.asleep_until > now() then raise exception 'نوم من كتر الأكل. استنى لحد الصحيان.'; end if;
end $$;
