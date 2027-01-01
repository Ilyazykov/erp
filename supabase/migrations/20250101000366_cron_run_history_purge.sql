-- Reuse the named job on deploy. Only finished runs are eligible.
select cron.schedule('cron-run-history-purge', '17 3 * * *', $$
  delete from cron.job_run_details
  where (status = 'succeeded' and end_time < now() - interval '24 hours')
     -- A server restart can leave a failed run without an end time.
     or (status = 'failed' and coalesce(end_time, start_time) < now() - interval '30 days');
$$);
