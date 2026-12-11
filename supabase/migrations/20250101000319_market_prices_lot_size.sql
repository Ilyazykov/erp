-- MOEX's lot (LOTSIZE: ELFV 1 000 shares, SBER 10): the RU Stocks allocator buys whole lots, not
-- single shares ("Buy 424 ELFV" can't be placed). Filled by update-market-prices for TQBR shares.
alter table public.market_prices add column if not exists lot_size integer;
