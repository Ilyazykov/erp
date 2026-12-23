-- A day's closing balance when its last rows share one minute (23.12.2026): T-Bank's credit card had +40 000 and
-- -40 000 at 13:13 on 12.12.2026, any of the two was taken, and the debt stood at 50 000 instead of 90 000 till
-- 15.12 -- which cut "с кредитки на накопительных" for good. bank_latest_balances has had this since ...315; the
-- history hadn't. The right row is the one whose balance is the last one known for sure (a row alone in its
-- minute) plus everything since; where the balances don't add up, the latest id, so that it's at least always the same.

do $mig$
declare
  def text := pg_get_functiondef('public.refresh_capital_daily(uuid,date,date)'::regprocedure);
  a text := 'order by coalesce(booked_at, tx_date) desc, tx_date desc) as rn
      from bank_transactions
';
  b text := 'order by coalesce(booked_at, tx_date) desc, tx_date desc,
                                  coalesce(round(balance_after, 2) = round(min_anchor + min_cum, 2), false) desc, id desc) as rn
      from (  -- rows of one minute: migration ...350
        select z.*, max(balance_after - min_cum) filter (where min_rows = 1) over (partition by account, currency, external_source, min_ag) as min_anchor
        from (
          select y.*, count(*) filter (where min_rows = 1) over (partition by account, currency, external_source
                                                          order by coalesce(booked_at, tx_date), tx_date) as min_ag
          from (
            select id, user_id, account, currency, external_source, product, balance_after, booked_at, tx_date,
                   sum(amount) over (partition by account, currency, external_source
                                     order by coalesce(booked_at, tx_date), tx_date) as min_cum,
                   count(*) over (partition by account, currency, external_source, coalesce(booked_at, tx_date), tx_date) as min_rows
            from bank_transactions
            where user_id = p_user and balance_after is not null
          ) y
        ) z
      ) bt
';
begin
  if position('migration ...350' in def) > 0 then return; end if;
  if (length(def) - length(replace(def, a, ''))) / length(a) <> 1 then
    raise exception 'refresh_capital_daily: the day''s last balance not found exactly once';
  end if;
  execute replace(def, a, b);
end
$mig$;

-- the whole history rebuilt with it (full_at: run_capital_refresh_step goes from the first day)
update public.capital_refresh_queue set full_at = null;
select public.request_capital_refresh(q.user_id) from (select distinct user_id from public.capital_refresh_queue) q;
