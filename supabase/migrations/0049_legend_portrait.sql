-- The fifth on respect wins a portrait nobody else can pick (owner's art, 2026-11-30). It lasts until the next
-- round's prizes, like the other winners' perks.
alter table public.profiles drop constraint profiles_avatar_check;
alter table public.profiles add constraint profiles_avatar_check
  check (avatar in ('boss', 'hood', 'hat', 'cap', 'sharp', 'pasha', 'legend') or avatar ~ '^p/[0-9a-f-]{36}/[0-9a-z]{8,40}\.jpg$');

do $p$
declare
  def text;
  edits text[][] := array[
    ['public.set_avatar(text)', '''sharp'', ''pasha'') then raise', '''sharp'', ''pasha'', ''legend'') then raise'],
    ['public.set_avatar(text)', 'update public.profiles set avatar = p_avatar', 'if p_avatar = ''legend'' and not private.placed_in(auth.uid(), ''overall'', 5) then raise exception ''الصورة دي للخامس في أبطال الاحترام بس.''; end if;
  update public.profiles set avatar = p_avatar'],
    ['private.round_prizes(integer)', 'where name_effect in (''crown'', ''bandit'');', 'where name_effect in (''crown'', ''bandit'');
  update public.profiles set avatar = null where avatar = ''legend'';']
  ];
begin
  for i in 1 .. array_length(edits, 1) loop
    def := replace(pg_get_functiondef(edits[i][1]::regprocedure), E'\r\n', E'\n');
    if position(edits[i][2] in def) = 0 then raise exception '% is not the expected version (%)', edits[i][1], edits[i][2]; end if;
    execute replace(def, edits[i][2], replace(edits[i][3], E'\r\n', E'\n'));
  end loop;
end $p$;
