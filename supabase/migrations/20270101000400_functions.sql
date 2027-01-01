-- Fungsi yang dipanggil klien lewat supabase.rpc().

-- Satu-satunya pintu publik ke jurnal: cuplikan yang dibekukan saat dibagikan, bukan jurnal aslinya.
create or replace function public.get_shared_journal(token text)
returns table (date date, snapshot_text text)
language sql stable security definer set search_path = '' as $$
  select j.date, s.snapshot_text
  from journal.sharing_permissions s
  join journal.daily_journals j on j.user_id = s.user_id and j.id = s.journal_id
  where length(get_shared_journal.token) >= 32
    and s.token = get_shared_journal.token
    and s.revoked_at is null and s.deleted_at is null and j.deleted_at is null
    and (s.expires_at is null or s.expires_at > now())
$$;

-- Catat kejadian dari aplikasi lain. Dipanggil dua kali dengan event_id yang sama: tetap satu baris,
-- isi pertama dipertahankan, created = false.
create or replace function public.ingest_event(
  app text, event_id text, entity text, entity_id text, event_type text, event_at timestamptz, payload jsonb default '{}'
) returns jsonb
language plpgsql security invoker set search_path = '' as $$
#variable_conflict use_column
declare v_id uuid;
begin
  if (select auth.uid()) is null then raise exception 'Belum masuk' using errcode = '42501'; end if;
  if coalesce(ingest_event.event_id, '') = '' then raise exception 'event_id wajib diisi' using errcode = '22023'; end if;
  insert into integration.integration_events as e (app, event_id, entity, entity_id, event_type, event_at, payload)
  values (ingest_event.app, ingest_event.event_id, ingest_event.entity, ingest_event.entity_id,
          ingest_event.event_type, ingest_event.event_at, ingest_event.payload)
  on conflict on constraint integration_events_event_key do nothing
  returning e.id into v_id;
  if v_id is not null then return jsonb_build_object('id', v_id, 'created', true); end if;
  select e.id into v_id from integration.integration_events e
  where e.user_id = (select auth.uid()) and e.app = ingest_event.app and e.event_id = ingest_event.event_id;
  return jsonb_build_object('id', v_id, 'created', false);
end $$;

-- Semua baris milik pemanggil, termasuk yang dihapus lunak. Berkas di Storage diunduh terpisah.
create or replace function public.export_my_data() returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare t text; part jsonb; result jsonb := '{}';
begin
  if (select auth.uid()) is null then raise exception 'Belum masuk' using errcode = '42501'; end if;
  foreach t in array core.user_tables() loop
    execute format('select coalesce(jsonb_agg(to_jsonb(x) - ''user_id'' - ''synced_at''), ''[]'') from %s x where x.user_id = (select auth.uid())', t) into part;
    result := result || jsonb_build_object(t, part);
  end loop;
  return jsonb_build_object('exported_at', now(), 'tables', result);
end $$;

-- Hapus permanen semua baris milik pemanggil di sembilan skema Life OS. Tidak menyentuh akun masuk, skema public,
-- berkas Storage (hapus lewat Storage API), maupun hitungan jatah AI.
-- SECURITY DEFINER karena audit_logs tidak bisa dihapus oleh pengguna secara langsung.
create or replace function public.delete_my_data(confirm text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); tables text[] := core.user_tables(); n bigint; result jsonb := '{}';
begin
  if me is null then raise exception 'Belum masuk' using errcode = '42501'; end if;
  if confirm is distinct from 'HAPUS SEMUA DATA SAYA' then
    raise exception 'Ketik persis: HAPUS SEMUA DATA SAYA' using errcode = '22023';
  end if;
  for i in reverse array_length(tables, 1)..1 loop
    execute format('delete from %s where user_id = $1', tables[i]) using me;
    get diagnostics n = row_count;
    result := result || jsonb_build_object(tables[i], n);
  end loop;
  return result;
end $$;

-- Ambil satu jatah AI hari ini (UTC). false = habis. Pengguna hanya bisa menaikkan hitungannya sendiri.
create or replace function public.ai_consume_quota(daily_limit integer) returns boolean
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); today date := (now() at time zone 'utc')::date;
begin
  if me is null then raise exception 'Belum masuk' using errcode = '42501'; end if;
  if coalesce(daily_limit, 0) < 1 then return false; end if;
  delete from integration.ai_usage where user_id = me and day < today - 30;
  insert into integration.ai_usage as u (user_id, day, calls) values (me, today, 1)
  on conflict (user_id, day) do update set calls = u.calls + 1 where u.calls < daily_limit;
  return found;
end $$;

-- Supabase memberi EXECUTE ke anon secara bawaan di skema public, jadi dicabut satu per satu.
revoke all on function public.get_shared_journal(text) from public, anon, authenticated;
revoke all on function public.ingest_event(text, text, text, text, text, timestamptz, jsonb) from public, anon, authenticated;
revoke all on function public.export_my_data() from public, anon, authenticated;
revoke all on function public.delete_my_data(text) from public, anon, authenticated;
revoke all on function public.ai_consume_quota(integer) from public, anon, authenticated;
grant execute on function public.get_shared_journal(text) to anon, authenticated;
grant execute on function public.ingest_event(text, text, text, text, text, timestamptz, jsonb) to authenticated;
grant execute on function public.export_my_data() to authenticated;
grant execute on function public.delete_my_data(text) to authenticated;
grant execute on function public.ai_consume_quota(integer) to authenticated;

-- PostgREST membaca ulang skema.
notify pgrst, 'reload schema';
