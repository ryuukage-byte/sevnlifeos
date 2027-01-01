-- Tiruan minimal Supabase untuk PostgreSQL polos. Dijalankan superuser (supabase_admin).
-- `postgres` sengaja bukan superuser tetapi BYPASSRLS, sama seperti di Supabase, supaya migrasi diuji dengan hak yang realistis.
create role postgres login nosuperuser bypassrls createdb createrole;
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
grant anon, authenticated, service_role to postgres;
grant all on database postgres to postgres;
grant all on schema public to postgres;
grant usage on schema public to anon, authenticated, service_role;
alter default privileges for role postgres in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges for role postgres in schema public grant all on tables to anon, authenticated, service_role;

create schema auth;
create table auth.users (id uuid primary key, email text);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claims', true)::jsonb ->> 'sub', '')::uuid
$$;
grant usage on schema auth to postgres, anon, authenticated, service_role;
grant all on auth.users to postgres;

create schema storage;
create table storage.buckets (id text primary key, name text not null unique, public boolean default false, file_size_limit bigint);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets, name text);
create function storage.foldername(name text) returns text[] language sql immutable as $$
  select (string_to_array(name, '/'))[1 : array_length(string_to_array(name, '/'), 1) - 1]
$$;
alter table storage.objects enable row level security;
alter table storage.objects owner to postgres; -- di Supabase asli pemiliknya lain, tetapi postgres diberi izin membuat policy
grant usage on schema storage to postgres, anon, authenticated;
grant all on storage.buckets to postgres;
grant all on storage.objects to anon, authenticated;

-- Tabel aplikasi lama yang tidak boleh tersentuh.
create table public.profiles (id int primary key, note text);
create table public.tasks (id int primary key, note text);
create table public.habits (id int primary key, note text);
insert into public.profiles values (1, 'lama'); insert into public.tasks values (1, 'lama'); insert into public.habits values (1, 'lama');
