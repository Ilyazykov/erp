-- A printed name tied to a product (product_aliases: "resolve" on the site, or an
-- import) now ties every line already in the database that prints the same name at
-- the same chain and has no product yet -- not only the one line resolved and the
-- receipts imported later (08.12.2026: "Блин Илья Муромец" resolved at Teremok in
-- Moscow left Teremok St Petersburg's 'Блин "Илья Муромец"' of 30.12.2025 at
-- "resolve"). The names compare as the import compares them (receipt_norm); an
-- alias for "any shop" (chain '') ties the lines of every chain.
-- Each line tied fires receipt_items_category_changed as a resolve by hand does.

create or replace function public.product_alias_links_lines()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  update receipt_items i set product_id = new.product_id
  from receipts r
  where r.id = i.receipt_id and i.product_id is null
    and receipt_norm(i.name_printed) = new.name_norm
    and (new.chain = '' or coalesce(r.chain, '') = new.chain);
  return null;
end $$;

drop trigger if exists product_alias_links_lines on public.product_aliases;
create trigger product_alias_links_lines
  after insert or update of product_id, name_norm, chain on public.product_aliases
  for each row execute function public.product_alias_links_lines();
