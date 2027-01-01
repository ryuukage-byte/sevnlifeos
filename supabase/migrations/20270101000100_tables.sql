-- SevnSoul Life OS: skema dan tabel.
-- Nama kolom = nama field di src/lib/types.ts. Kecocokannya diperiksa supabase/tests/run.sh.
-- Migrasi ini tidak menyentuh tabel apa pun di skema public. Butuh PostgreSQL 15+ (on delete set null per kolom).
--
-- Foreign key memakai (user_id, xxx_id) supaya baris hanya bisa menempel pada induk milik pengguna yang sama.

create schema if not exists core;
create schema if not exists planning;
create schema if not exists journal;
create schema if not exists learning;
create schema if not exists tracking;
create schema if not exists finance;
create schema if not exists health;
create schema if not exists analytics;
create schema if not exists integration;

-- Satu baris per pengguna; lokal ber-id "me", di server kuncinya user_id.
create table if not exists core.user_settings (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  display_name text not null default '',
  city text not null default '',
  latitude double precision not null,
  longitude double precision not null,
  timezone text not null default 'Asia/Tokyo',
  prayer_method text not null default 'MuslimWorldLeague' check (prayer_method in ('MuslimWorldLeague','Singapore','UmmAlQura','Egyptian','Karachi','NorthAmerica')),
  asr_madhab text not null default 'shafi' check (asr_madhab in ('shafi','hanafi')),
  prayer_enabled boolean not null default true,
  prayer_duration_min integer not null default 15,
  friday_prayer boolean not null default true,
  sleep_target_min integer not null default 420,
  default_bedtime_min integer not null default 1380,
  base_currency text not null default 'JPY' check (base_currency in ('JPY','IDR','USD')),
  theme text not null default 'auto' check (theme in ('auto','light','dark')),
  ai_enabled boolean not null default false,
  onboarded boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  is_demo boolean not null default false,
  synced_at timestamptz not null default clock_timestamp()
);
create index if not exists user_settings_sync_idx on core.user_settings (user_id, synced_at);

create table if not exists planning.life_goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null,
  description text not null default '',
  domain text not null check (domain in ('deen','health','knowledge','career','creation','finance','social')),
  start_date date not null,
  target_date date not null,
  success_criteria text not null default '',
  measurement_method text not null default '',
  target_value numeric,
  current_value numeric,
  unit text not null default '',
  status text not null default 'active' check (status in ('active','paused','done','dropped')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  is_demo boolean not null default false,
  synced_at timestamptz not null default clock_timestamp(),
  unique (user_id, id)
);
create index if not exists life_goals_sync_idx on planning.life_goals (user_id, synced_at);
create index if not exists life_goals_target_date_idx on planning.life_goals (user_id, target_date);

create table if not exists planning.milestones (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  goal_id uuid not null,
  title text not null,
  target_date date not null,
  done_at timestamptz,
  sort integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  is_demo boolean not null default false,
  synced_at timestamptz not null default clock_timestamp(),
  unique (user_id, id),
  foreign key (user_id, goal_id) references planning.life_goals (user_id, id) on delete cascade deferrable initially immediate
);
create index if not exists milestones_sync_idx on planning.milestones (user_id, synced_at);
create index if not exists milestones_target_date_idx on planning.milestones (user_id, target_date);
create index if not exists milestones_goal_id_idx on planning.milestones (user_id, goal_id);

create table if not exists planning.projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  goal_id uuid,
  milestone_id uuid,
  title text not null,
  domain text not null check (domain in ('deen','health','knowledge','career','creation','finance','social')),
  start_date date not null,
  target_date date not null,
  status text not null default 'active' check (status in ('active','paused','done','dropped')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  is_demo boolean not null default false,
  synced_at timestamptz not null default clock_timestamp(),
  unique (user_id, id),
  foreign key (user_id, goal_id) references planning.life_goals (user_id, id) on delete set null (goal_id) deferrable initially immediate,
  foreign key (user_id, milestone_id) references planning.milestones (user_id, id) on delete set null (milestone_id) deferrable initially immediate
);
create index if not exists projects_sync_idx on planning.projects (user_id, synced_at);
create index if not exists projects_target_date_idx on planning.projects (user_id, target_date);
create index if not exists projects_goal_id_idx on planning.projects (user_id, goal_id);
create index if not exists projects_milestone_id_idx on planning.projects (user_id, milestone_id);

create table if not exists planning.tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  project_id uuid,
  milestone_id uuid,
  goal_id uuid,
  title text not null,
  domain text not null check (domain in ('deen','health','knowledge','career','creation','finance','social')),
  duration_min integer not null,
  priority smallint not null default 2 check (priority between 1 and 3),
  energy text not null default 'medium' check (energy in ('low','medium','high')),
  earliest_date date,
  due_date date,
  status text not null default 'open' check (status in ('open','done','dropped')),
  done_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  is_demo boolean not null default false,
  synced_at timestamptz not null default clock_timestamp(),
  foreign key (user_id, project_id) references planning.projects (user_id, id) on delete set null (project_id) deferrable initially immediate,
  foreign key (user_id, milestone_id) references planning.milestones (user_id, id) on delete set null (milestone_id) deferrable initially immediate,
  foreign key (user_id, goal_id) references planning.life_goals (user_id, id) on delete set null (goal_id) deferrable initially immediate
);
create index if not exists tasks_sync_idx on planning.tasks (user_id, synced_at);
create index if not exists tasks_due_date_idx on planning.tasks (user_id, due_date);
create index if not exists tasks_project_id_idx on planning.tasks (user_id, project_id);
create index if not exists tasks_milestone_id_idx on planning.tasks (user_id, milestone_id);
create index if not exists tasks_goal_id_idx on planning.tasks (user_id, goal_id);

create table if not exists planning.routines (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null,
  domain text not null check (domain in ('deen','health','knowledge','career','creation','finance','social')),
  duration_min integer not null,
  weekdays integer[] not null default '{}',
  preferred_start_min integer,
  energy text not null default 'medium' check (energy in ('low','medium','high')),
  only_days_off boolean not null default false,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  is_demo boolean not null default false,
  synced_at timestamptz not null default clock_timestamp()
);
create index if not exists routines_sync_idx on planning.routines (user_id, synced_at);

create table if not exists planning.shift_types (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  code text not null,
  label text not null default '',
  start_min integer not null,
  end_min integer not null,
  commute_min integer not null default 0,
  is_off boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  is_demo boolean not null default false,
  synced_at timestamptz not null default clock_timestamp(),
  unique (user_id, id)
);
create index if not exists shift_types_sync_idx on planning.shift_types (user_id, synced_at);

create table if not exists planning.work_shifts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  date date not null,
  shift_type_id uuid not null,
  note text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  is_demo boolean not null default false,
  synced_at timestamptz not null default clock_timestamp(),
  foreign key (user_id, shift_type_id) references planning.shift_types (user_id, id) on delete cascade deferrable initially immediate
);
create index if not exists work_shifts_sync_idx on planning.work_shifts (user_id, synced_at);
create index if not exists work_shifts_date_idx on planning.work_shifts (user_id, date);
create index if not exists work_shifts_shift_type_id_idx on planning.work_shifts (user_id, shift_type_id);

create table if not exists planning.calendar_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null,
  domain text not null check (domain in ('deen','health','knowledge','career','creation','finance','social')),
  date date not null,
  start_min integer not null,
  end_min integer not null,
  location text not null default '',
  note text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  is_demo boolean not null default false,
  synced_at timestamptz not null default clock_timestamp()
);
create index if not exists calendar_events_sync_idx on planning.calendar_events (user_id, synced_at);
create index if not exists calendar_events_date_idx on planning.calendar_events (user_id, date);

-- source_id menunjuk tabel yang berbeda menurut kind, jadi tanpa foreign key.
create table if not exists planning.schedules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  date date not null,
  start_min integer not null,
  end_min integer not null,
  title text not null,
  domain text not null check (domain in ('deen','health','knowledge','career','creation','finance','social')),
  kind text not null check (kind in ('sleep','prayer','shift','commute','event','routine','task','unplanned')),
  status text not null default 'planned' check (status in ('planned','done','missed','moved','unplanned')),
  source_id text,
  locked boolean not null default false,
  moved_to_date date,
  note text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  is_demo boolean not null default false,
  synced_at timestamptz not null default clock_timestamp()
);
create index if not exists schedules_sync_idx on planning.schedules (user_id, synced_at);
create index if not exists schedules_date_idx on planning.schedules (user_id, date);

-- original_text dikunci trigger.
create table if not exists journal.daily_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  date date not null,
  at_min integer not null,
  original_text text not null,
  input_kind text not null default 'text' check (input_kind in ('text','voice','image','receipt')),
  tags text[] not null default '{}',
  status text not null default 'saved' check (status in ('saved','processed','failed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  is_demo boolean not null default false,
  synced_at timestamptz not null default clock_timestamp(),
  unique (user_id, id)
);
create index if not exists daily_entries_sync_idx on journal.daily_entries (user_id, synced_at);
create index if not exists daily_entries_date_idx on journal.daily_entries (user_id, date);

-- Berkasnya di bucket private; di sini hanya path.
create table if not exists journal.journal_attachments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  entry_id uuid not null,
  name text not null default '',
  mime text not null default '',
  size bigint not null default 0,
  storage_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  is_demo boolean not null default false,
  synced_at timestamptz not null default clock_timestamp(),
  foreign key (user_id, entry_id) references journal.daily_entries (user_id, id) on delete cascade deferrable initially immediate
);
create index if not exists journal_attachments_sync_idx on journal.journal_attachments (user_id, synced_at);
create index if not exists journal_attachments_entry_id_idx on journal.journal_attachments (user_id, entry_id);

-- linked_id menunjuk transaksi / health_log / learning_session, jadi tanpa foreign key.
create table if not exists journal.journal_insights (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  entry_id uuid not null,
  date date not null,
  kind text not null check (kind in ('experience','work','nutrition','activity','learning','finance','social','spiritual','reflection','sleep')),
  title text not null,
  evidence text not null default '',
  amount numeric,
  currency text check (currency in ('JPY','IDR','USD')),
  duration_min numeric,
  quantity text,
  linked_id text,
  origin text not null check (origin in ('user','imported','ai','estimate')),
  verification text not null check (verification in ('verified','pending','rejected')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  is_demo boolean not null default false,
  synced_at timestamptz not null default clock_timestamp(),
  foreign key (user_id, entry_id) references journal.daily_entries (user_id, id) on delete cascade deferrable initially immediate
);
create index if not exists journal_insights_sync_idx on journal.journal_insights (user_id, synced_at);
create index if not exists journal_insights_date_idx on journal.journal_insights (user_id, date);
create index if not exists journal_insights_entry_id_idx on journal.journal_insights (user_id, entry_id);

create table if not exists journal.writing_feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  entry_id uuid not null,
  original_text text not null,
  corrected_text text not null,
  notes jsonb not null default '[]',
  engine text not null check (engine in ('local','ai')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  is_demo boolean not null default false,
  synced_at timestamptz not null default clock_timestamp(),
  foreign key (user_id, entry_id) references journal.daily_entries (user_id, id) on delete cascade deferrable initially immediate
);
create index if not exists writing_feedback_sync_idx on journal.writing_feedback (user_id, synced_at);
create index if not exists writing_feedback_entry_id_idx on journal.writing_feedback (user_id, entry_id);

create table if not exists journal.daily_journals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  date date not null,
  narrative text not null default '',
  key_events text[] not null default '{}',
  reflections text[] not null default '{}',
  open_questions text[] not null default '{}',
  engine text not null check (engine in ('local','ai')),
  edited boolean not null default false,
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  is_demo boolean not null default false,
  synced_at timestamptz not null default clock_timestamp(),
  unique (user_id, id)
);
create index if not exists daily_journals_sync_idx on journal.daily_journals (user_id, synced_at);
create index if not exists daily_journals_date_idx on journal.daily_journals (user_id, date);

-- Publik hanya lewat public.get_shared_journal(token).
create table if not exists journal.sharing_permissions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  journal_id uuid not null,
  token text not null unique check (length(token) >= 32),
  snapshot_text text not null,
  expires_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  is_demo boolean not null default false,
  synced_at timestamptz not null default clock_timestamp(),
  foreign key (user_id, journal_id) references journal.daily_journals (user_id, id) on delete cascade deferrable initially immediate
);
create index if not exists sharing_permissions_sync_idx on journal.sharing_permissions (user_id, synced_at);
create index if not exists sharing_permissions_journal_id_idx on journal.sharing_permissions (user_id, journal_id);

create table if not exists learning.learning_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  date date not null,
  subject text not null,
  duration_min numeric not null,
  items numeric,
  source_app text not null check (source_app in ('lifeos','journal','sevnquest','sevntracker','sevnlifeos')),
  origin text not null check (origin in ('user','imported','ai','estimate')),
  verification text not null check (verification in ('verified','pending','rejected')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  is_demo boolean not null default false,
  synced_at timestamptz not null default clock_timestamp()
);
create index if not exists learning_sessions_sync_idx on learning.learning_sessions (user_id, synced_at);
create index if not exists learning_sessions_date_idx on learning.learning_sessions (user_id, date);

create table if not exists tracking.habits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null,
  domain text not null check (domain in ('deen','health','knowledge','career','creation','finance','social')),
  weekdays integer[] not null default '{}',
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  is_demo boolean not null default false,
  synced_at timestamptz not null default clock_timestamp(),
  unique (user_id, id)
);
create index if not exists habits_sync_idx on tracking.habits (user_id, synced_at);

-- Tidak unik per hari: dua perangkat luring boleh mencentang hari yang sama.
create table if not exists tracking.habit_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  habit_id uuid not null,
  date date not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  is_demo boolean not null default false,
  synced_at timestamptz not null default clock_timestamp(),
  foreign key (user_id, habit_id) references tracking.habits (user_id, id) on delete cascade deferrable initially immediate
);
create index if not exists habit_logs_sync_idx on tracking.habit_logs (user_id, synced_at);
create index if not exists habit_logs_date_idx on tracking.habit_logs (user_id, date);
create index if not exists habit_logs_habit_id_idx on tracking.habit_logs (user_id, habit_id);

create table if not exists health.health_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  date date not null,
  kind text not null check (kind in ('sleep','workout','meal','weight')),
  title text not null default '',
  duration_min numeric,
  value numeric,
  unit text not null default '',
  origin text not null check (origin in ('user','imported','ai','estimate')),
  verification text not null check (verification in ('verified','pending','rejected')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  is_demo boolean not null default false,
  synced_at timestamptz not null default clock_timestamp()
);
create index if not exists health_logs_sync_idx on health.health_logs (user_id, synced_at);
create index if not exists health_logs_date_idx on health.health_logs (user_id, date);

create table if not exists finance.accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null,
  currency text not null check (currency in ('JPY','IDR','USD')),
  opening_balance numeric not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  is_demo boolean not null default false,
  synced_at timestamptz not null default clock_timestamp(),
  unique (user_id, id)
);
create index if not exists accounts_sync_idx on finance.accounts (user_id, synced_at);

create table if not exists finance.receipts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  date date not null,
  merchant text not null default '',
  total numeric,
  currency text not null check (currency in ('JPY','IDR','USD')),
  raw_text text not null default '',
  storage_path text,
  total_only boolean not null default false,
  origin text not null check (origin in ('user','imported','ai','estimate')),
  verification text not null check (verification in ('verified','pending','rejected')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  is_demo boolean not null default false,
  synced_at timestamptz not null default clock_timestamp(),
  unique (user_id, id)
);
create index if not exists receipts_sync_idx on finance.receipts (user_id, synced_at);
create index if not exists receipts_date_idx on finance.receipts (user_id, date);

create table if not exists finance.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  date date not null,
  kind text not null check (kind in ('income','expense','transfer')),
  amount numeric not null,
  currency text not null check (currency in ('JPY','IDR','USD')),
  category text not null default '',
  merchant text not null default '',
  note text not null default '',
  account_id uuid,
  to_account_id uuid,
  receipt_id uuid,
  source_app text not null check (source_app in ('lifeos','journal','sevnquest','sevntracker','sevnlifeos')),
  dedupe_key text not null default '',
  origin text not null check (origin in ('user','imported','ai','estimate')),
  verification text not null check (verification in ('verified','pending','rejected')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  is_demo boolean not null default false,
  synced_at timestamptz not null default clock_timestamp(),
  unique (user_id, id),
  foreign key (user_id, account_id) references finance.accounts (user_id, id) on delete set null (account_id) deferrable initially immediate,
  foreign key (user_id, to_account_id) references finance.accounts (user_id, id) on delete set null (to_account_id) deferrable initially immediate,
  foreign key (user_id, receipt_id) references finance.receipts (user_id, id) on delete set null (receipt_id) deferrable initially immediate
);
create index if not exists transactions_sync_idx on finance.transactions (user_id, synced_at);
create index if not exists transactions_date_idx on finance.transactions (user_id, date);
create index if not exists transactions_account_id_idx on finance.transactions (user_id, account_id);
create index if not exists transactions_to_account_id_idx on finance.transactions (user_id, to_account_id);
create index if not exists transactions_receipt_id_idx on finance.transactions (user_id, receipt_id);
-- Sengaja tidak unik: pengguna yang memutuskan apakah dua transaksi memang sama.
create index if not exists transactions_dedupe_idx on finance.transactions (user_id, dedupe_key) where deleted_at is null and dedupe_key <> '';

create table if not exists finance.transaction_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  transaction_id uuid not null,
  name text not null,
  amount numeric,
  qty numeric not null default 1,
  name_source text not null check (name_source in ('receipt','user','ai')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  is_demo boolean not null default false,
  synced_at timestamptz not null default clock_timestamp(),
  foreign key (user_id, transaction_id) references finance.transactions (user_id, id) on delete cascade deferrable initially immediate
);
create index if not exists transaction_items_sync_idx on finance.transaction_items (user_id, synced_at);
create index if not exists transaction_items_transaction_id_idx on finance.transaction_items (user_id, transaction_id);

create table if not exists finance.budgets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  month text not null check (month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  category text not null,
  amount numeric not null,
  currency text not null check (currency in ('JPY','IDR','USD')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  is_demo boolean not null default false,
  synced_at timestamptz not null default clock_timestamp()
);
create index if not exists budgets_sync_idx on finance.budgets (user_id, synced_at);
create index if not exists budgets_month_idx on finance.budgets (user_id, month);

create table if not exists finance.savings_goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null,
  target_amount numeric not null,
  saved_amount numeric not null default 0,
  currency text not null check (currency in ('JPY','IDR','USD')),
  target_date date,
  goal_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  is_demo boolean not null default false,
  synced_at timestamptz not null default clock_timestamp(),
  foreign key (user_id, goal_id) references planning.life_goals (user_id, id) on delete set null (goal_id) deferrable initially immediate
);
create index if not exists savings_goals_sync_idx on finance.savings_goals (user_id, synced_at);
create index if not exists savings_goals_goal_id_idx on finance.savings_goals (user_id, goal_id);

create table if not exists analytics.reviews (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  period text not null check (period in ('week','month','quarter')),
  start_date date not null,
  end_date date not null,
  summary text not null default '',
  wins text not null default '',
  lessons text not null default '',
  next_focus text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  is_demo boolean not null default false,
  synced_at timestamptz not null default clock_timestamp()
);
create index if not exists reviews_sync_idx on analytics.reviews (user_id, synced_at);
create index if not exists reviews_start_date_idx on analytics.reviews (user_id, start_date);

create table if not exists integration.connected_apps (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  app text not null check (app in ('lifeos','journal','sevnquest','sevntracker','sevnlifeos')),
  status text not null check (status in ('connected','disconnected','error')),
  last_sync_at timestamptz,
  config jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  is_demo boolean not null default false,
  synced_at timestamptz not null default clock_timestamp()
);
create index if not exists connected_apps_sync_idx on integration.connected_apps (user_id, synced_at);
create index if not exists connected_apps_app_idx on integration.connected_apps (user_id, app);

create table if not exists integration.external_id_mappings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  app text not null check (app in ('lifeos','journal','sevnquest','sevntracker','sevnlifeos')),
  entity text not null,
  external_id text not null,
  internal_id text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  is_demo boolean not null default false,
  synced_at timestamptz not null default clock_timestamp()
);
create index if not exists external_id_mappings_sync_idx on integration.external_id_mappings (user_id, synced_at);
create unique index if not exists external_id_mappings_unique_idx on integration.external_id_mappings (user_id, app, entity, external_id) where deleted_at is null;

create table if not exists integration.integration_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  event_id text not null,
  app text not null check (app in ('lifeos','journal','sevnquest','sevntracker','sevnlifeos')),
  entity text not null default '',
  entity_id text not null default '',
  event_type text not null default '',
  event_at timestamptz not null,
  status text not null default 'received' check (status in ('received','applied','skipped','failed')),
  retry_count integer not null default 0,
  error text not null default '',
  payload jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  is_demo boolean not null default false,
  synced_at timestamptz not null default clock_timestamp(),
  constraint integration_events_event_key unique (user_id, app, event_id)
);
create index if not exists integration_events_sync_idx on integration.integration_events (user_id, synced_at);
create index if not exists integration_events_event_at_idx on integration.integration_events (user_id, event_at);

-- Hanya bisa ditambah; lihat migrasi keamanan.
create table if not exists integration.audit_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  action text not null,
  entity text not null default '',
  entity_id text not null default '',
  detail text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  is_demo boolean not null default false,
  synced_at timestamptz not null default clock_timestamp()
);
create index if not exists audit_logs_sync_idx on integration.audit_logs (user_id, synced_at);
create index if not exists audit_logs_created_at_idx on integration.audit_logs (user_id, created_at);

-- Jatah AI harian. Hanya jumlah panggilan; isi permintaan tidak pernah disimpan. Bukan bagian dari sinkronisasi.
create table if not exists integration.ai_usage (
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null,
  calls integer not null default 0,
  primary key (user_id, day)
);
