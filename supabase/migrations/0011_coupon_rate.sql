-- Coupons (owner, 2026-11-29): at most 300, and one every 20 minutes (72 a day). Start stays 200 (0010).
-- Energy keeps the testing rate from 0007 (+5 every 3 minutes, up to max_energy).
alter table public.player_state alter column max_coupons set default 300;
update public.player_state set max_coupons = 300 where max_coupons < 300;

create or replace function private.sync_state() returns public.player_state
language plpgsql security definer set search_path = '' as $$
declare s public.player_state; n int; t timestamptz := now();
begin
  if auth.uid() is null then raise exception 'سجّل دخولك الأول.'; end if;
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

revoke execute on function private.sync_state() from public, anon, authenticated;
