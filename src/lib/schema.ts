/** Idempotent schema. Runs on `npm run db:setup` and on every local PGlite start. */
export const SCHEMA_SQL = `
create table if not exists users (
  id text primary key,
  email text unique,
  name text not null,
  password_hash text,
  diet text not null check (diet in ('veg','jain','eggetarian','nonveg')),
  allergens jsonb not null default '[]',
  other_allergens jsonb not null default '[]',
  budget integer check (budget > 0),
  city text not null,
  address_line text not null,
  lat double precision not null,
  lng double precision not null,
  is_test boolean not null default false,
  created_at timestamptz not null default now()
);
create table if not exists auth_tokens (
  token_hash text primary key,
  user_id text not null references users(id) on delete cascade,
  label text not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create table if not exists restaurants (
  id text primary key,
  name text not null,
  city text not null,
  cuisine text not null,
  description text not null,
  lat double precision not null,
  lng double precision not null,
  rating double precision not null,
  open_hours text not null,
  is_open boolean not null,
  price_band integer not null
);
create index if not exists restaurants_city on restaurants(city);
create table if not exists dishes (
  id text primary key,
  restaurant_id text not null references restaurants(id),
  name text not null,
  veg_type text not null check (veg_type in ('veg','egg','nonveg')),
  jain_friendly boolean not null,
  spice_level integer not null,
  allergens jsonb not null,
  price integer not null,
  prep_minutes integer not null,
  rating double precision not null
);
create index if not exists dishes_restaurant on dishes(restaurant_id);
create table if not exists carts (
  user_id text primary key references users(id) on delete cascade,
  restaurant_id text references restaurants(id),
  avoid jsonb not null default '[]',
  diet_override text,
  max_total integer,
  updated_at timestamptz not null default now()
);
create table if not exists cart_items (
  user_id text not null references carts(user_id) on delete cascade,
  dish_id text not null references dishes(id),
  added_by text not null default '',
  quantity integer not null check (quantity between 1 and 50),
  created_at timestamptz not null default now(),
  primary key (user_id, dish_id, added_by)
);
create table if not exists confirmations (
  id text primary key,
  user_id text not null references users(id) on delete cascade,
  cart_hash text not null,
  total integer not null,
  stage integer not null check (stage in (1, 2)),
  reasons jsonb not null default '[]',
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz
);
create index if not exists confirmations_user on confirmations(user_id);
create table if not exists orders (
  id text primary key,
  user_id text not null references users(id) on delete cascade,
  restaurant_id text not null references restaurants(id),
  confirmation_id text not null unique references confirmations(id),
  status text not null check (status in ('PLACED','ACCEPTED','PREPARING','OUT_FOR_DELIVERY','DELIVERED','CANCELLED')),
  total integer not null,
  eta_minutes integer not null,
  delivery_address text not null,
  placed_at timestamptz not null
);
alter table orders add column if not exists rating integer check (rating between 1 and 5);
create index if not exists orders_user on orders(user_id, placed_at desc);
create table if not exists order_items (
  order_id text not null references orders(id) on delete cascade,
  dish_id text not null references dishes(id),
  added_by text not null default '',
  name text not null,
  quantity integer not null,
  unit_price integer not null,
  primary key (order_id, dish_id, added_by)
);
create table if not exists order_events (
  order_id text not null references orders(id) on delete cascade,
  status text not null,
  at timestamptz not null,
  primary key (order_id, status)
);
create table if not exists group_links (
  code text primary key,
  host_user_id text not null references users(id) on delete cascade,
  expires_at timestamptz not null
);
create table if not exists rate_limits (
  key text primary key,
  window_start timestamptz not null,
  hits integer not null
);
`;
