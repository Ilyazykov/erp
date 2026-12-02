-- TBC's statement of 02.12.2026 names an exchange in Georgian: "კონვერტაცია (კროს-კურსი: 1 USD = 2.5795 GEL)"
-- (the export of 31.10 had "Currency exchange (კროს-კურსი: ...)"). Its two legs weren't paired (...139 looked for
-- '^currency exchange' only), and the USD leg of 27.11.2026, -8 394.80, was counted as spending (Other). Both
-- wordings now: the pairing, and the Currency exchange rule's description.

do $mig$
declare
  def text := pg_get_functiondef('public.match_internal_transfers'::regproc);
  old_re text := $q$b.description ~* '^currency exchange'$q$;
  new_re text := $q$b.description ~* '^(currency exchange|კონვერტაცია)'$q$;
begin
  if position(new_re in def) > 0 then return; end if;
  if (length(def) - length(replace(def, old_re, ''))) / length(old_re) <> 1 then
    raise exception 'match_internal_transfers: the TBC exchange filter not found exactly once';
  end if;
  execute replace(def, old_re, new_re);
end
$mig$;

update public.expense_rules set description_re = description_re || '|^Currency exchange \(|^კონვერტაცია'
where category = 'Currency exchange' and description_re like '^Exchanged |%' and description_re not like '%კონვერტაცია%';

select public.request_capital_refresh(u.user_id) from (select distinct user_id from public.bank_transactions where account = 'TBC Bank') u;
