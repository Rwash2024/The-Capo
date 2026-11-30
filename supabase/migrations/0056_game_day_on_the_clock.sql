-- The game day starts at 00:00, 06:00, 12:00 and 18:00 Cairo time, like the game clock on screen that runs four
-- times faster (owner, 2026-11-30). Round 1 moved back 1h50 to the boundary; new rounds are aligned by a trigger.
create function private.align_round() returns trigger language plpgsql security definer set search_path = '' as $$
declare local_start timestamp := new.starts_at at time zone 'Africa/Cairo'; aligned timestamptz;
begin
  aligned := (date_trunc('day', local_start) + floor(extract(hour from local_start) / 6) * interval '6 hours') at time zone 'Africa/Cairo';
  new.ends_at := new.ends_at - (new.starts_at - aligned);
  new.break_until := new.break_until - (new.starts_at - aligned);
  new.starts_at := aligned;
  return new;
end $$;
revoke execute on function private.align_round() from public, anon, authenticated;
create trigger align_round before insert on public.rounds for each row execute function private.align_round();
update public.rounds set starts_at = '2026-11-28 16:00:00+00', ends_at = '2026-12-19 16:00:00+00', break_until = '2026-12-21 16:00:00+00' where no = 1;
