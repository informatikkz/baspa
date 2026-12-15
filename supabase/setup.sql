-- BASPA AI: Supabase дерекқорын баптау.
-- Supabase → SQL Editor → New query → осы мәтінді толық қойып, Run басыңыз.

-- 1. Сайт мазмұны сақталатын кесте (бір жол, id = 1)
create table if not exists public.site_content (
  id int primary key,
  data jsonb not null,
  updated_at timestamptz default now()
);
alter table public.site_content enable row level security;

-- 2. Әкімші: Authentication бөлімінде ЕҢ БІРІНШІ құрылған пайдаланушы
create or replace function public.is_baspa_admin()
returns boolean language sql security definer set search_path = public, auth stable as $$
  select auth.uid() is not null
     and auth.uid() = (select id from auth.users order by created_at asc limit 1);
$$;

-- 3. Барлығы оқи алады, тек әкімші жаза алады
drop policy if exists "baspa read" on public.site_content;
drop policy if exists "baspa insert" on public.site_content;
drop policy if exists "baspa update" on public.site_content;
create policy "baspa read" on public.site_content for select using (true);
create policy "baspa insert" on public.site_content for insert with check (public.is_baspa_admin());
create policy "baspa update" on public.site_content for update using (public.is_baspa_admin()) with check (public.is_baspa_admin());

-- 4. Суреттер үшін ашық қойма (bucket)
insert into storage.buckets (id, name, public) values ('images', 'images', true)
on conflict (id) do update set public = true;
drop policy if exists "baspa img read" on storage.objects;
drop policy if exists "baspa img insert" on storage.objects;
drop policy if exists "baspa img update" on storage.objects;
drop policy if exists "baspa img delete" on storage.objects;
create policy "baspa img read" on storage.objects for select using (bucket_id = 'images');
create policy "baspa img insert" on storage.objects for insert with check (bucket_id = 'images' and public.is_baspa_admin());
create policy "baspa img update" on storage.objects for update using (bucket_id = 'images' and public.is_baspa_admin());
create policy "baspa img delete" on storage.objects for delete using (bucket_id = 'images' and public.is_baspa_admin());
