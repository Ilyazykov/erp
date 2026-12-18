-- Product groups: the same thing in different packs or places (Cheetos cheese
-- snacks: 50 g and 85 g in Tbilisi, 6 x 13 g in London). A product's dialog
-- can then show the whole group's prices per 100 g (or per litre), a line per
-- product and city, next to the per-pack view of the product alone (18.12.2026).
-- The name is free text, shared like the rest of the catalog: products with the
-- same group_name are one group.
alter table public.products add column if not exists group_name text;

create index if not exists products_group_name_idx on public.products (group_name) where group_name is not null;

update public.products set group_name = 'Cheetos cheese snacks'
where id in (14, 88, 240) and group_name is null;
