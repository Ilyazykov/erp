-- A new deposit or savings account had no price until update-market-prices' next hourly run, and the
-- total left it out meanwhile (TBC's 6 393.05 GEL deposit, 23.12.2026). Its price is only its currency's
-- rate, which is stored already (FX:<currency>): written with its first trade. The hourly run then keeps it.
create or replace function public.price_new_deposit() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into market_prices (ticker, price_usd, native_price, currency, asset_class, source, as_of, updated_at,
                             infra_region, instrument_type, underlying_currency)
  select new.ticker, fx.price_usd, 1, new.currency,
         case when new.ticker like 'SAVINGS:%' then 'savings_account' else 'deposit' end, fx.source, fx.as_of, now(),
         case when new.currency = 'RUB' then 'ru' else 'foreign' end,
         case when new.ticker like 'SAVINGS:%' then 'liquid' else 'deposit' end, new.currency
  from market_prices fx where fx.ticker = 'FX:' || new.currency
  on conflict (ticker) do nothing;
  return null;
end $$;
revoke execute on function public.price_new_deposit() from public, anon, authenticated;

drop trigger if exists price_new_deposit on public.trades;
create trigger price_new_deposit after insert on public.trades
  for each row when (new.ticker like 'DEPOSIT:%' or new.ticker like 'SAVINGS:%')
  execute function public.price_new_deposit();
