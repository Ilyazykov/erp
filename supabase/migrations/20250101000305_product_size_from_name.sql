-- A product's size from its name when not given: "Bakuriani water 1.5 L" is 1.5 l,
-- "Brie cheese 150 g" 150 g. A pack of pieces ("Choco Pie 30 g x6") is the pack: 180 g.
-- Set on insert and on a rename, never over a size set by hand.
create or replace function public.product_size_from_name() returns trigger
language plpgsql set search_path to 'public' as $$
declare
  m text[];
  n text[];
begin
  if new.size_value is not null or new.name_en is null then return new; end if;
  m := regexp_match(new.name_en, '(\d+(?:[.,]\d+)?)\s*(ml|l|g|kg)\M', 'i');
  if m is null then return new; end if;
  new.size_value := replace(m[1], ',', '.')::numeric;
  new.size_unit := lower(m[2]);
  -- "30 g x6", "30 g × 6"
  n := regexp_match(new.name_en, '\d+(?:[.,]\d+)?\s*(?:ml|l|g|kg)\s*[x×]\s*(\d+)\M', 'i');
  if n is not null then new.size_value := new.size_value * n[1]::numeric; end if;
  return new;
end $$;

drop trigger if exists product_size_from_name on public.products;
create trigger product_size_from_name before insert or update of name_en on public.products
  for each row execute function public.product_size_from_name();
