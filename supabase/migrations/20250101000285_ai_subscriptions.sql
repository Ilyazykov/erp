-- AI subscriptions, a category of its own (01.12.2026, the user); "by group" it's with the other
-- subscriptions (js/app/expenses-data.js). Paid to the service itself -- by the row's text, before
-- the rule of the subscriptions (Midjourney was in Shopping). Through Apple the bank's row says
-- APPLE.COM/BILL only: by the line of Apple's purchase history, "ChatGPT Plus · ChatGPT", "Claude
-- Pro - Monthly · Claude by Anthropic" -- refresh_expenses, steps 4b / 4c, where the line has no
-- category of its own. The ones to come too.

create or replace function public.receipt_item_category(p_name text)
returns text language sql immutable set search_path = public as $$
  select case when p_name ~* ' · (chatgpt|openai|claude by anthropic|grok|perplexity|midjourney)' then 'AI subscriptions' end
$$;

do $mig$
declare
  d text := pg_get_functiondef('public.refresh_expenses(uuid)'::regprocedure);
  a text := $t$coalesce(i.category, p.category) as cat, i.line_total$t$;
  b text := $t$coalesce(i.category, p.category, receipt_item_category(i.name_en)) as cat, i.line_total  -- migration ...285$t$;
begin
  if position('migration ...285' in d) > 0 then return; end if;
  if position(a in d) = 0 then raise exception 'refresh_expenses: the receipt lines'' category not found'; end if;
  execute replace(d, a, b);
end $mig$;

insert into public.expense_rules (user_id, priority, category, text_re, not_bought, note)
select u.user_id, 13, 'AI subscriptions', 'anthropic|\yclaude(\.ai)?\y|openai|chatgpt|\ycursor\y|midjourney', false,
  'AI subscriptions paid to the service itself; through Apple -- by the purchase''s line (migration ...285)'
from (select distinct user_id from public.expense_rules) u
where not exists (select 1 from public.expense_rules r where r.user_id = u.user_id and r.category = 'AI subscriptions');

select public.request_capital_refresh(q.user_id) from (select distinct user_id from public.capital_refresh_queue) q;
