-- Trigger sinkronisasi, RLS, dan hak akses.

-- Daftar tabel data pengguna, urut induk ke anak. Dipakai migrasi ini, ekspor, dan penghapusan data.
create or replace function core.user_tables() returns text[]
language sql immutable set search_path = '' as $$
  select array[
    'core.user_settings', 'planning.life_goals', 'planning.milestones', 'planning.projects',
    'planning.tasks', 'planning.routines', 'planning.shift_types', 'planning.work_shifts',
    'planning.calendar_events', 'planning.schedules', 'journal.daily_entries', 'journal.journal_attachments',
    'journal.journal_insights', 'journal.writing_feedback', 'journal.daily_journals', 'journal.sharing_permissions',
    'learning.learning_sessions', 'tracking.habits', 'tracking.habit_logs', 'health.health_logs',
    'finance.accounts', 'finance.receipts', 'finance.transactions', 'finance.transaction_items',
    'finance.budgets', 'finance.savings_goals', 'analytics.reviews', 'integration.connected_apps',
    'integration.external_id_mappings', 'integration.integration_events', 'integration.audit_logs'
  ]
$$;

-- synced_at diisi jam server. Tulisan yang lebih lama dari isi server dilewati tanpa error:
-- upsert dari klien tetap sukses dengan 0 baris, lalu klien mengambil versi server.
create or replace function core.sync_row() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if new.user_id is distinct from old.user_id then
      raise exception 'user_id tidak boleh diubah' using errcode = '42501';
    end if;
    if new.updated_at < old.updated_at then return null; end if;
  end if;
  new.synced_at := clock_timestamp();
  return new;
end $$;

create or replace function journal.lock_original_text() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.original_text is distinct from old.original_text then
    raise exception 'original_text tidak boleh diubah' using errcode = '23514';
  end if;
  return new;
end $$;

-- Klien mengirim lewat upsert, jadi pengiriman ulang butuh hak UPDATE. Trigger ini membuat UPDATE itu
-- tidak pernah mengubah apa pun: log audit praktis hanya bisa ditambah.
create or replace function integration.keep_audit() returns trigger
language plpgsql set search_path = '' as $$ begin return null; end $$;

revoke all on function core.user_tables(), core.sync_row(), journal.lock_original_text(), integration.keep_audit() from public;
grant execute on function core.user_tables() to authenticated;

do $$
declare t text; s text;
begin
  foreach s in array array['core','planning','journal','learning','tracking','finance','health','analytics','integration'] loop
    execute format('revoke all on schema %I from public, anon', s);
    execute format('grant usage on schema %I to authenticated', s);
  end loop;

  foreach t in array core.user_tables() loop
    -- Nama berawalan angka: trigger jalan menurut abjad, tulisan basi harus gugur lebih dulu.
    execute format('drop trigger if exists "10_sync_row" on %s', t);
    execute format('create trigger "10_sync_row" before insert or update on %s for each row execute function core.sync_row()', t);

    execute format('alter table %s enable row level security', t);
    execute format('alter table %s force row level security', t);
    execute format('revoke all on %s from public, anon, authenticated', t);
    execute format('grant select, insert, update on %s to authenticated', t);

    execute format('drop policy if exists own_select on %s', t);
    execute format('drop policy if exists own_insert on %s', t);
    execute format('drop policy if exists own_update on %s', t);
    execute format('drop policy if exists own_delete on %s', t);
    execute format('create policy own_select on %s for select to authenticated using ((select auth.uid()) = user_id)', t);
    execute format('create policy own_insert on %s for insert to authenticated with check ((select auth.uid()) = user_id)', t);
    execute format('create policy own_update on %s for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t);
    if t <> 'integration.audit_logs' then
      execute format('grant delete on %s to authenticated', t);
      execute format('create policy own_delete on %s for delete to authenticated using ((select auth.uid()) = user_id)', t);
    end if;
  end loop;
end $$;

drop trigger if exists "20_lock_original_text" on journal.daily_entries;
create trigger "20_lock_original_text" before update on journal.daily_entries
  for each row execute function journal.lock_original_text();
drop trigger if exists "00_keep_audit" on integration.audit_logs;
create trigger "00_keep_audit" before update on integration.audit_logs
  for each row execute function integration.keep_audit();

-- Tanpa policy dan tanpa grant: hanya public.ai_consume_quota yang menyentuhnya.
alter table integration.ai_usage enable row level security;
alter table integration.ai_usage force row level security;
revoke all on integration.ai_usage from public, anon, authenticated;
