-- Bucket privat untuk lampiran. Path: <user_id>/<tabel>/<id baris>.
insert into storage.buckets (id, name, public, file_size_limit)
values ('private', 'private', false, 20971520)
on conflict (id) do nothing;

do $$
begin
  if (select public from storage.buckets where id = 'private') then
    raise exception 'Bucket "private" sudah ada tetapi publik. Jadikan privat dulu sebelum menjalankan migrasi ini.';
  end if;
end $$;

drop policy if exists sevnlife_private_select on storage.objects;
drop policy if exists sevnlife_private_insert on storage.objects;
drop policy if exists sevnlife_private_update on storage.objects;
drop policy if exists sevnlife_private_delete on storage.objects;
create policy sevnlife_private_select on storage.objects for select to authenticated
  using (bucket_id = 'private' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy sevnlife_private_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'private' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy sevnlife_private_update on storage.objects for update to authenticated
  using (bucket_id = 'private' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'private' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy sevnlife_private_delete on storage.objects for delete to authenticated
  using (bucket_id = 'private' and (storage.foldername(name))[1] = (select auth.uid())::text);
