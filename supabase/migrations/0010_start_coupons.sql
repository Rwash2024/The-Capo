-- Every new player starts with 200 coupons (owner, 2026-11-29). The hourly refill still stops at max_coupons (10),
-- so the starting stock is spent down first; sync_state keeps coupons above the maximum the same way it keeps energy.
alter table public.player_state alter column coupons set default 200;
