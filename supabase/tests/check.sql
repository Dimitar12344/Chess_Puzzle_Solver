-- Run only in the disposable test database with a stub auth.users table.
begin;
do $$
declare
  player uuid := gen_random_uuid();
  first_id bigint;
  role_name text;
  t text;
begin
  if (select count(*) from chess.puzzles where ladder_number is not null) <> 552
    or (select count(mate_in) from chess.puzzles) <> 344
    or (select count(gain_cp) from chess.puzzles) <> 208
    or exists (select 1 from original o left join chess.puzzles p using (fen)
               where o.id is distinct from p.id or o.ladder_number is distinct from p.ladder_number)
    then raise exception 'Catalog import or ID stability failed';
  end if;
  foreach role_name in array array['anon','authenticated'] loop
    if has_schema_privilege(role_name, 'chess', 'usage') then raise exception 'Schema exposed'; end if;
    foreach t in array array['chess.puzzles','chess.completions','chess.attempts'] loop
      if has_table_privilege(role_name,t,'SELECT,INSERT,UPDATE,DELETE')
         or not (select relrowsecurity from pg_class where oid=t::regclass)
        then raise exception 'Table exposed %',t;
      end if;
    end loop;
  end loop;
  select id into strict first_id from chess.puzzles where ladder_number=1;
  insert into auth.users values (player);
  insert into chess.attempts(user_id,puzzle_id,solved) values (player,first_id,true);
  insert into chess.completions(user_id,puzzle_id) values (player,first_id);
  begin
    insert into chess.completions(user_id,puzzle_id) values (player,first_id);
    raise exception 'Duplicate completion accepted';
  exception when unique_violation then null; end;
  begin
    update chess.puzzles set difficulty=2.7 where id=first_id;
    raise exception 'Invalid rating accepted';
  exception when check_violation then null; end;
  delete from auth.users where id=player;
  if exists(select from chess.attempts) or exists(select from chess.completions)
    then raise exception 'Orphaned user data';
  end if;
  raise notice '552 puzzles verified, stable IDs, permissions, constraints and user deletion passed';
end $$;
rollback;
