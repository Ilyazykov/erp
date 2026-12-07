-- Two refresh_expenses runs for one user at once doubled the expenses tab
-- (08.12.2026: 35 907 rows instead of 17 951, the run after a deploy and a
-- run by hand): each deletes the rows the other has not committed yet and
-- inserts its own. A transaction-level advisory lock per user makes the second
-- run wait for the first. The lock is re-entrant within the transaction, so
-- step 5a calling the function again does not wait on itself.

do $mig$
declare
  d text := pg_get_functiondef('public.refresh_expenses(uuid)'::regprocedure);
  a text := $a$begin
  -- 1. the category of each row out$a$;
  b text := $b$begin
  perform pg_advisory_xact_lock(hashtext('refresh_expenses'), hashtext(p_user::text));  -- migration ...302

  -- 1. the category of each row out$b$;
begin
  if position('migration ...302' in d) > 0 then return; end if;
  if position(a in d) = 0 then raise exception 'refresh_expenses: step 1 not found'; end if;
  execute replace(d, a, b);
end $mig$;
