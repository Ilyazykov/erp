-- Duration-based services store their duration in minutes, priced per hour in Products.
alter table public.products
  drop constraint products_size_unit_check,
  add constraint products_size_unit_check check (size_unit in ('g','kg','ml','l','pcs','min'));
