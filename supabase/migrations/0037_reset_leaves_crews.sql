-- Starting over also gives up the seat in any crew still waiting (gang job or street crew). Without this the
-- seat outlived the reset and leaving it afterwards paid energy into the new state.
do $p$
declare def text := pg_get_functiondef('public.reset_account()'::regprocedure);
begin
  if position('delete from public.player_state where player_id = uid;' in def) = 0 or position('street_seats' in def) > 0 then
    raise exception 'reset_account is not the expected version';
  end if;
  def := replace(def, 'delete from public.player_state where player_id = uid;',
    'delete from public.gang_seats where player_id = uid;
  delete from public.street_seats where player_id = uid;
  delete from public.player_state where player_id = uid;');
  execute def;
end $p$;
