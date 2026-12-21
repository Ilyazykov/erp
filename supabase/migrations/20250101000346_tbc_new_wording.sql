-- TBC words the card rows booked from 18.12.2026 on anew: "გადახდა - SPAR, ბარათი VISA Wallet,
-- ტრანზაქციის თანხა 14.19 GEL, 2026-12-15 00:00:00, , MCC: 5411, ..." for "POS wallet - SPAR, ...",
-- "განაღდება - ATM ..." for a cash withdrawal. The merchant is still the text up to the first
-- comma, with the new prefix off too: "spar", the same key as before.
create or replace function public.merchant_key(p text) returns text
language sql immutable as $$
  select nullif(trim(split_part(split_part(
    regexp_replace(lower(coalesce(p, '')), '^(pos wallet - |pos - |pos |გადახდა - |განაღდება - )', ''), ',', 1), '>', 1)), '')
$$;

-- Two rules, for whoever has TBC's rules (152: its card payments by their MCC):
--   - the bank's fee for a withdrawal, "ATM CASH wallet (Cardless withdrawal commision) - ATM ...",
--     is a fee; before rule 9 (180), which takes any "ATM" for money moved to cash
--   - MCC 4111, city transport ("TBCTPMTR", Tbilisi's metro and buses)
insert into public.expense_rules (user_id, priority, category, account, description_re, note)
select r.user_id, v.priority, v.category, 'TBC Bank', v.re, v.note
from public.expense_rules r
cross join (values
  (179, 'Fees', 'withdrawal commi', 'TBC''s fee for a cash withdrawal (migration ...346)'),
  (1059, 'Other transport', 'MCC: 4111\y', 'TBC card payments by their MCC: city transport (migration ...346)')
) v(priority, category, re, note)
where r.id = 152
  and not exists (select 1 from public.expense_rules x where x.user_id = r.user_id and x.description_re = v.re);
