-- Uji perilaku: RLS, kepemilikan FK, trigger, dan fungsi. Dijalankan superuser yang berganti peran.
\set ON_ERROR_STOP on
\set QUIET on
set client_min_messages = notice;
create schema t;
grant usage on schema t to public;
create function t.ok(cond boolean, name text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'GAGAL: %', name; end if;
  raise notice 'ok: %', name;
end $$;
create function t.fails(q text, state text, name text) returns void language plpgsql as $$
begin
  begin
    execute q;
  exception when others then
    if sqlstate <> state then raise exception 'GAGAL: % (dapat % %, harap %)', name, sqlstate, sqlerrm, state; end if;
    raise notice 'ok: %', name; return;
  end;
  raise exception 'GAGAL: % (tidak ditolak)', name;
end $$;
-- Jumlah baris yang tersentuh sebuah perintah.
create function t.n(q text) returns bigint language plpgsql as $$
declare n bigint; begin execute q; get diagnostics n = row_count; return n; end $$;
create function t.be(who text) returns void language plpgsql as $$
begin
  if who = 'anon' then perform set_config('request.jwt.claims', '', false); perform set_config('role', 'anon', false);
  else
    perform set_config('request.jwt.claims', jsonb_build_object('sub', t.u(who), 'role', 'authenticated')::text, false);
    perform set_config('role', 'authenticated', false);
  end if;
end $$;
create function t.u(who text) returns uuid language sql immutable as $$ select md5('user-' || who)::uuid $$;
create function t.id(who text, what text) returns uuid language sql immutable as $$ select md5(who || '/' || what)::uuid $$;
-- Kolom data sebuah tabel, tanpa synced_at (klien tidak pernah mengirimnya).
create function t.cols(tbl text) returns text[] language sql stable security definer as $$
  select array_agg(quote_ident(attname) order by attnum) from pg_attribute
  where attrelid = tbl::regclass and attnum > 0 and not attisdropped and attname <> 'synced_at'
$$;
-- Meniru upsert PostgREST.
create function t.upsert(tbl text, r jsonb) returns bigint language plpgsql as $$
declare c text[] := t.cols(tbl); n bigint; k text := case when tbl = 'core.user_settings' then 'user_id' else 'id' end;
begin
  execute format('insert into %1$s (%2$s) select %2$s from jsonb_populate_record(null::%1$s, $1) on conflict (%3$s) do update set %4$s',
    tbl, array_to_string(c, ', '), k, (select string_agg(x || ' = excluded.' || x, ', ') from unnest(c) x)) using r;
  get diagnostics n = row_count; return n;
end $$;

-- Satu baris lengkap di setiap tabel, disisipkan sebagai pengguna itu sendiri.
create function t.seed(w text) returns void language plpgsql as $$
declare d date := '2027-01-01';
begin
  insert into core.user_settings (latitude, longitude) values (34.9, 138.3);
  insert into planning.life_goals (id, title, domain, start_date, target_date) values (t.id(w,'goal'), 'G', 'knowledge', d, d);
  insert into planning.milestones (id, goal_id, title, target_date) values (t.id(w,'ms'), t.id(w,'goal'), 'M', d);
  insert into planning.projects (id, goal_id, milestone_id, title, domain, start_date, target_date) values (t.id(w,'proj'), t.id(w,'goal'), t.id(w,'ms'), 'P', 'career', d, d);
  insert into planning.tasks (id, project_id, goal_id, title, domain, duration_min) values (t.id(w,'task'), t.id(w,'proj'), t.id(w,'goal'), 'T', 'career', 30);
  insert into planning.routines (title, domain, duration_min, weekdays) values ('R', 'health', 30, '{1,3}');
  insert into planning.shift_types (id, code, start_min, end_min) values (t.id(w,'st'), 'N', 1020, 1980);
  insert into planning.work_shifts (date, shift_type_id) values (d, t.id(w,'st'));
  insert into planning.calendar_events (title, domain, date, start_min, end_min) values ('E', 'social', d, 1, 2);
  insert into planning.schedules (date, start_min, end_min, title, domain, kind) values (d, 1, 2, 'B', 'deen', 'prayer');
  insert into journal.daily_entries (id, date, at_min, original_text, tags) values (t.id(w,'entry'), d, 1, 'teks asli', '{a}');
  insert into journal.journal_attachments (entry_id) values (t.id(w,'entry'));
  insert into journal.journal_insights (entry_id, date, kind, title, origin, verification) values (t.id(w,'entry'), d, 'work', 'I', 'ai', 'pending');
  insert into journal.writing_feedback (entry_id, original_text, corrected_text, engine) values (t.id(w,'entry'), 'a', 'b', 'local');
  insert into journal.daily_journals (id, date, narrative, engine) values (t.id(w,'journal'), d, 'rahasia', 'local');
  insert into journal.sharing_permissions (id, journal_id, token, snapshot_text) values (t.id(w,'share'), t.id(w,'journal'), repeat(w, 40), 'cuplikan ' || w);
  insert into learning.learning_sessions (date, subject, duration_min, source_app, origin, verification) values (d, 'S', 12.5, 'lifeos', 'user', 'verified');
  insert into tracking.habits (id, title, domain) values (t.id(w,'habit'), 'H', 'deen');
  insert into tracking.habit_logs (habit_id, date) values (t.id(w,'habit'), d);
  insert into health.health_logs (date, kind, origin, verification) values (d, 'sleep', 'user', 'verified');
  insert into finance.accounts (id, name, currency) values (t.id(w,'acc'), 'A', 'JPY');
  insert into finance.receipts (id, date, currency, origin, verification) values (t.id(w,'rcpt'), d, 'JPY', 'user', 'verified');
  insert into finance.transactions (id, date, kind, amount, currency, account_id, receipt_id, source_app, dedupe_key, origin, verification)
    values (t.id(w,'tx'), d, 'expense', 380, 'JPY', t.id(w,'acc'), t.id(w,'rcpt'), 'lifeos', 'k', 'user', 'verified');
  insert into finance.transaction_items (transaction_id, name, name_source) values (t.id(w,'tx'), 'teh', 'receipt');
  insert into finance.budgets (month, category, amount, currency) values ('2027-01', 'Makan', 1, 'JPY');
  insert into finance.savings_goals (title, target_amount, currency, goal_id) values ('S', 1, 'JPY', t.id(w,'goal'));
  insert into analytics.reviews (period, start_date, end_date) values ('week', d, d);
  insert into integration.connected_apps (app, status) values ('sevnquest', 'connected');
  insert into integration.external_id_mappings (app, entity, external_id, internal_id) values ('sevntracker', 'tx', 'x1', 'i1');
  insert into integration.integration_events (event_id, app, event_at) values ('seed', 'sevnquest', now());
  insert into integration.audit_logs (action, entity, entity_id, detail) values ('uji', 'x', 'me', 'asli');
end $$;

insert into auth.users values (t.u('a')), (t.u('b')), (t.u('c'));
select t.be('a'); select t.seed('a'); reset role;
select t.be('b'); select t.seed('b'); reset role;

-- ---------- setiap tabel ----------
create table t.rows (tbl text, who text, r jsonb);
grant select on t.rows to public;
do $$ declare x text; w text; begin
  foreach x in array core.user_tables() loop foreach w in array array['a','b'] loop
    execute format('insert into t.rows select %L, %L, to_jsonb(q) - ''synced_at'' from %s q where user_id = %L', x, w, x, t.u(w));
  end loop; end loop;
end $$;
select t.ok((select count(*) from t.rows) = 2 * cardinality(core.user_tables()), 'setiap tabel terisi satu baris per pengguna');
select t.ok((select bool_and(c.relrowsecurity and c.relforcerowsecurity) from unnest(core.user_tables()) x join pg_class c on c.oid = x::regclass), 'RLS aktif dan dipaksa di semua tabel');

do $$ declare x text; n bigint; r jsonb; mine jsonb; before timestamptz; after timestamptz; begin
  foreach x in array core.user_tables() loop
    r := (select q.r from t.rows q where tbl = x and who = 'a');
    mine := (select q.r from t.rows q where tbl = x and who = 'b');
    perform t.be('b');
    execute format('select count(*) from %s', x) into n;
    perform t.ok(n = 1, x || ': B hanya melihat barisnya sendiri');
    perform t.ok(t.n(format('update %s set deleted_at = now() where user_id = %L', x, t.u('a'))) = 0, x || ': B tidak bisa mengubah baris A');
    if x = 'integration.audit_logs' then
      perform t.fails(format('delete from %s', x), '42501', x || ': tidak bisa dihapus');
    else
      perform t.ok(t.n(format('delete from %s where user_id = %L', x, t.u('a'))) = 0, x || ': B tidak bisa menghapus baris A');
    end if;
    perform t.fails(format('select t.upsert(%L, %L)', x, r || jsonb_build_object('id', gen_random_uuid())), '42501', x || ': B tidak bisa menulis atas nama A');
    if x <> 'core.user_settings' then
      perform t.fails(format('select t.upsert(%L, %L)', x, mine || jsonb_build_object('id', r ->> 'id')), '42501', x || ': B tidak bisa merebut id milik A');
    end if;
    -- pengiriman ulang aman
    execute format('select synced_at from %s', x) into before;
    n := t.upsert(x, mine);
    execute format('select synced_at from %s', x) into after;
    perform t.ok(case when x = 'integration.audit_logs' then n = 0 and after = before else n = 1 and after > before end, x || ': kirim ulang aman');
    perform set_config('role', 'none', false);
    perform t.be('anon');
    perform t.fails(format('select 1 from %s', x), '42501', x || ': anon ditolak');
    perform set_config('role', 'none', false);
  end loop;
end $$;

-- ---------- kepemilikan FK ----------
-- Untuk tiap FK antar tabel: baris B yang menunjuk induk milik A harus ditolak.
do $$ declare f record; r jsonb; cnt int := 0; begin
  for f in select c.conrelid::regclass::text child, c.confrelid::regclass::text parent,
      (select attname from pg_attribute where attrelid = c.conrelid and attnum = c.conkey[2]) col
    from pg_constraint c where c.contype = 'f' and cardinality(c.conkey) = 2 and c.conrelid::regclass::text = any (core.user_tables())
  loop
    r := (select q.r from t.rows q where tbl = f.child and who = 'b') || jsonb_build_object(f.col, (select q.r ->> 'id' from t.rows q where tbl = f.parent and who = 'a'));
    perform t.be('b');
    perform t.fails(format('select t.upsert(%L, %L)', f.child, r), '23503', f.child || '.' || f.col || ': induk milik A ditolak');
    perform set_config('role', 'none', false);
    cnt := cnt + 1;
  end loop;
  perform t.ok(cnt = 17, 'jumlah FK antar tabel = 17 (dapat ' || cnt || ')');
end $$;

-- ---------- trigger ----------
select t.be('a');
select t.ok(t.n(format('update planning.tasks set title = ''baru'', updated_at = ''2027-02-02'' where id = %L', t.id('a','task'))) = 1, 'tulisan baru diterima');
select t.ok(t.upsert('planning.tasks', (select to_jsonb(x) from planning.tasks x) || '{"title":"basi","updated_at":"2027-02-01"}') = 0, 'upsert basi: 0 baris, tanpa error');
select t.ok((select title from planning.tasks) = 'baru', 'isi server tidak tertimpa tulisan basi');
select t.ok(t.n(format('update planning.tasks set title = ''imbang'', updated_at = ''2027-02-02'' where id = %L', t.id('a','task'))) = 1, 'waktu yang sama diterima');
select t.ok(t.n('insert into planning.tasks (title, domain, duration_min, synced_at) values (''x'', ''deen'', 1, ''1999-01-01'')') = 1 and (select min(synced_at) from planning.tasks) > now() - interval '1 hour', 'synced_at kiriman klien diabaikan');
select t.fails(format('update planning.tasks set user_id = %L', t.u('b')), '42501', 'user_id tidak bisa dipindah');
select t.fails('update journal.daily_entries set original_text = ''ubah'', updated_at = now() + interval ''1 day''', '23514', 'original_text terkunci');
select t.ok(t.n('update journal.daily_entries set tags = ''{b}'', status = ''processed''') = 1, 'kolom lain di catatan tetap bisa diubah');
select t.n('update integration.audit_logs set detail = ''palsu''');
select t.ok((select detail from integration.audit_logs) = 'asli', 'log audit tidak berubah');
select t.fails('insert into planning.tasks (title, domain, duration_min) values (''x'', ''ngawur'', 1)', '23514', 'enum di luar kontrak ditolak');
insert into finance.transactions (date, kind, amount, currency, source_app, dedupe_key, origin, verification) values ('2027-01-01', 'expense', 380, 'JPY', 'lifeos', 'k', 'user', 'verified');
select t.ok((select count(*) from finance.transactions where dedupe_key = 'k') = 2, 'dedupe_key boleh kembar');
select t.fails('insert into integration.external_id_mappings (app, entity, external_id, internal_id) values (''sevntracker'', ''tx'', ''x1'', ''i2'')', '23505', 'id luar unik');
-- hapus induk: opsional dilepas, wajib ikut terhapus
delete from planning.life_goals;
select t.ok((select goal_id is null and project_id is not null from planning.tasks where id = t.id('a','task')), 'hapus tujuan: tugas tetap ada, goal_id dilepas');
select t.ok((select count(*) from planning.milestones) = 0, 'hapus tujuan: tonggak ikut terhapus');
reset role;

-- ---------- berbagi ----------
select t.be('anon');
select t.ok((select g.snapshot_text = 'cuplikan a' and g.date = '2027-01-01' from public.get_shared_journal(repeat('a', 40)) g), 'tautan sah terbaca anon');
select t.ok((select count(*) from public.get_shared_journal(repeat('x', 40))) = 0, 'token salah: kosong');
select t.ok((select count(*) from public.get_shared_journal(null)) = 0, 'token null: kosong');
select t.fails('select public.export_my_data()', '42501', 'anon tidak bisa ekspor');
select t.fails('select public.delete_my_data(''HAPUS SEMUA DATA SAYA'')', '42501', 'anon tidak bisa hapus');
select t.fails('select public.ai_consume_quota(5)', '42501', 'anon tidak bisa memakai jatah AI');
select t.fails('select public.ingest_event(''lifeos'',''e'',''x'',''x'',''x'',now(),''{}'')', '42501', 'anon tidak bisa ingest');
reset role;
select t.be('a'); update journal.sharing_permissions set revoked_at = now(); reset role;
select t.be('anon'); select t.ok((select count(*) from public.get_shared_journal(repeat('a', 40))) = 0, 'tautan dicabut: kosong'); reset role;
select t.be('b'); update journal.sharing_permissions set expires_at = now() + interval '1 hour'; reset role;
select t.be('anon'); select t.ok((select count(*) from public.get_shared_journal(repeat('b', 40))) = 1, 'belum kedaluwarsa: terbaca'); reset role;
select t.be('b'); update journal.sharing_permissions set expires_at = now() - interval '1 second'; reset role;
select t.be('anon'); select t.ok((select count(*) from public.get_shared_journal(repeat('b', 40))) = 0, 'kedaluwarsa: kosong'); reset role;
select t.be('b');
select t.fails(format('insert into journal.sharing_permissions (journal_id, token, snapshot_text) values (%L, ''pendek'', ''x'')', t.id('b','journal')), '23514', 'token pendek ditolak');

-- ---------- ingest ----------
create temp table ev as select public.ingest_event('sevnquest', 'e1', 'session', 's1', 'done', now(), '{"n":1}') r;
select t.ok((select (r ->> 'created')::boolean from ev), 'ingest pertama membuat baris');
select t.ok((select public.ingest_event('sevnquest', 'e1', 'session', 's1', 'done', now(), '{"n":2}') = jsonb_build_object('id', r -> 'id', 'created', false) from ev), 'ingest kedua mengembalikan baris yang sama');
select t.ok((select count(*) = 1 and min(payload ->> 'n') = '1' from integration.integration_events where event_id = 'e1'), 'isi pertama dipertahankan');
reset role; select t.be('a');
select t.ok((public.ingest_event('sevnquest', 'e1', 'session', 's1', 'done', now(), '{}') ->> 'created')::boolean, 'event_id yang sama boleh untuk pengguna lain');

-- ---------- jatah AI ----------
select t.ok(public.ai_consume_quota(2) and public.ai_consume_quota(2) and not public.ai_consume_quota(2), 'jatah AI habis setelah 2');
select t.ok(not public.ai_consume_quota(0), 'jatah 0 menutup AI');
select t.fails('update integration.ai_usage set calls = 0', '42501', 'jatah AI tidak bisa direset pengguna');

-- ---------- storage ----------
select t.ok(t.n(format('insert into storage.objects (bucket_id, name) values (''private'', %L)', t.u('a') || '/attachments/1')) = 1, 'unggah ke folder sendiri');
select t.fails(format('insert into storage.objects (bucket_id, name) values (''private'', %L)', t.u('b') || '/attachments/1'), '42501', 'unggah ke folder orang ditolak');
reset role; select t.be('b');
select t.ok((select count(*) from storage.objects) = 0, 'berkas orang lain tidak terlihat');
reset role; select t.be('anon');
select t.ok((select count(*) from storage.objects) = 0, 'anon tidak melihat berkas');
reset role;
select t.ok((select not public from storage.buckets where id = 'private'), 'bucket privat');

-- ---------- ekspor dan hapus ----------
select t.be('b');
select t.ok((select count(*) from jsonb_object_keys(public.export_my_data() -> 'tables')) = cardinality(core.user_tables()), 'ekspor memuat semua tabel');
select t.ok(public.export_my_data()::text not like '%' || t.u('a') || '%' and public.export_my_data()::text not like '%cuplikan a%', 'ekspor B tidak memuat data A');
select t.fails('select public.delete_my_data(''ya'')', '22023', 'hapus butuh kalimat persis');
select public.delete_my_data('HAPUS SEMUA DATA SAYA') is not null as x \gset
reset role;
do $$ declare x text; a bigint; b bigint; ta bigint := 0; tb bigint := 0; begin
  foreach x in array core.user_tables() loop
    execute format('select count(*) filter (where user_id = %L), count(*) filter (where user_id = %L) from %s', t.u('a'), t.u('b'), x) into a, b;
    ta := ta + a; tb := tb + b;
  end loop;
  perform t.ok(tb = 0, 'semua data B terhapus'); perform t.ok(ta > 25, 'data A utuh (' || ta || ' baris)');
end $$;
delete from auth.users where id = t.u('a');
select t.ok((select count(*) from planning.tasks) = 0, 'hapus akun ikut menghapus datanya');
select t.ok((select string_agg(note, '') from (select note from public.profiles union all select note from public.tasks union all select note from public.habits) q) = 'lamalamalama', 'tabel public lama utuh');
