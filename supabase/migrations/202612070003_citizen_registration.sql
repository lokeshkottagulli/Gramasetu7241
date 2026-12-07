-- Existing passes remain printable without an applicant profile.
alter table public.citizen_passes add column if not exists applicant jsonb;
