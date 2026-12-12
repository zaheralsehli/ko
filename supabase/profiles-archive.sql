-- Personal archive for every person in the club: athlete data, photo gallery, championships.
begin;

alter table public.members add column if not exists height_cm numeric(5,1) check (height_cm between 50 and 250);
alter table public.members add column if not exists weight_kg numeric(5,1) check (weight_kg between 15 and 250);
alter table public.members add column if not exists weight_class text;
alter table public.members add column if not exists belt text;
alter table public.members add column if not exists sport text;
alter table public.members add column if not exists bio text;
alter table public.staff add column if not exists gender text;
alter table public.staff add column if not exists birth_date date;
alter table public.staff add column if not exists height_cm numeric(5,1) check (height_cm between 50 and 250);
alter table public.staff add column if not exists weight_kg numeric(5,1) check (weight_kg between 15 and 250);
alter table public.staff add column if not exists weight_class text;
alter table public.staff add column if not exists belt text;
alter table public.staff add column if not exists sport text;
alter table public.staff add column if not exists bio text;

-- Weight history (members already have progress_logs; this covers staff too).
create table if not exists public.person_weights (
  id uuid primary key default gen_random_uuid(),
  owner_type text not null check (owner_type in ('member','staff')),
  owner_id uuid not null,
  weight_kg numeric(5,1) not null check (weight_kg between 15 and 250),
  measured_on date not null default current_date,
  recorded_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);
create index if not exists person_weights_owner on public.person_weights(owner_type, owner_id, measured_on desc);

create table if not exists public.championships (
  id uuid primary key default gen_random_uuid(),
  owner_type text not null check (owner_type in ('member','staff')),
  owner_id uuid not null,
  title text not null check (length(trim(title)) between 2 and 160),
  held_on date not null,
  location text,
  organizer text,
  level text check (level in ('local','national','arab','asian','international','club')),
  sport text,
  weight_class text,
  belt text,
  result text not null check (result in ('gold','silver','bronze','fourth','participation','other')),
  placement text,
  notes text,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);
create index if not exists championships_owner on public.championships(owner_type, owner_id, held_on desc);

-- Files live on disk (KO_UPLOAD_DIR); this table holds the metadata.
create table if not exists public.person_photos (
  id uuid primary key default gen_random_uuid(),
  owner_type text not null check (owner_type in ('member','staff')),
  owner_id uuid not null,
  championship_id uuid references public.championships(id) on delete cascade,
  file_name text not null unique,
  mime_type text not null check (mime_type in ('image/jpeg','image/png','image/webp')),
  size_bytes int not null check (size_bytes between 1 and 8388608),
  width int, height int,
  caption text,
  is_primary boolean not null default false,
  uploaded_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);
create index if not exists person_photos_owner on public.person_photos(owner_type, owner_id, created_at desc);
create unique index if not exists person_photos_one_primary on public.person_photos(owner_type, owner_id) where is_primary;

alter table public.person_weights enable row level security;
alter table public.championships enable row level security;
alter table public.person_photos enable row level security;
revoke all on public.person_weights, public.championships, public.person_photos from public, anon, authenticated;
grant select, insert, update, delete on public.person_weights, public.championships, public.person_photos to service_role;

notify pgrst, 'reload schema';
commit;
