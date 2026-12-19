-- SANAD initial PostgreSQL schema for Supabase
create extension if not exists pgcrypto;
create type public.listing_kind as enum ('request','offer');
create type public.listing_status as enum ('open','matched','in_progress','completed','closed');
create table public.profiles (
 id uuid primary key references auth.users(id) on delete cascade,
 display_name text not null check(char_length(display_name) between 2 and 70),
 bio text not null default '' check(char_length(bio)<=500),
 city text not null default '',
 skills text[] not null default '{}',
 availability text not null default 'مرن',
 is_public boolean not null default false,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create table public.listings (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references public.profiles(id) on delete cascade,
 kind public.listing_kind not null,
 title text not null check(char_length(title) between 5 and 100),
 description text not null check(char_length(description) between 10 and 1200),
 category text not null,
 skills text[] not null default '{}',
 city text not null default '',
 remote boolean not null default false,
 availability text not null default 'مرن',
 terms text not null default 'قابل للنقاش',
 status public.listing_status not null default 'open',
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index listings_open_kind_created on public.listings(kind,created_at desc) where status='open';
create index listings_city on public.listings(city);
create index listings_skills_gin on public.listings using gin(skills);
create table public.matches (
 id uuid primary key default gen_random_uuid(),
 request_id uuid not null references public.listings(id) on delete cascade,
 offer_id uuid not null references public.listings(id) on delete cascade,
 score smallint not null check(score between 0 and 100),
 reasons text[] not null default '{}',
 created_at timestamptz not null default now(),
 unique(request_id,offer_id), check(request_id<>offer_id)
);
create table public.conversations (
 id uuid primary key default gen_random_uuid(),
 listing_id uuid not null references public.listings(id) on delete cascade,
 participant_a uuid not null references public.profiles(id) on delete cascade,
 participant_b uuid not null references public.profiles(id) on delete cascade,
 created_at timestamptz not null default now(),
 check(participant_a<>participant_b)
);
create table public.messages (
 id uuid primary key default gen_random_uuid(),
 conversation_id uuid not null references public.conversations(id) on delete cascade,
 sender_id uuid not null references public.profiles(id) on delete cascade,
 body text not null check(char_length(body) between 1 and 3000),
 created_at timestamptz not null default now()
);
create index messages_conversation_created on public.messages(conversation_id,created_at);
create table public.reports (
 id uuid primary key default gen_random_uuid(),
 reporter_id uuid not null references public.profiles(id) on delete cascade,
 listing_id uuid references public.listings(id) on delete set null,
 reported_user_id uuid references public.profiles(id) on delete set null,
 reason text not null check(char_length(reason) between 5 and 1000),
 status text not null default 'pending' check(status in ('pending','reviewing','resolved','dismissed')),
 created_at timestamptz not null default now()
);
create table public.blocks (
 blocker_id uuid not null references public.profiles(id) on delete cascade,
 blocked_id uuid not null references public.profiles(id) on delete cascade,
 created_at timestamptz not null default now(),
 primary key(blocker_id,blocked_id),check(blocker_id<>blocked_id)
);
create table public.reviews (
 id uuid primary key default gen_random_uuid(),
 reviewer_id uuid not null references public.profiles(id) on delete cascade,
 reviewed_id uuid not null references public.profiles(id) on delete cascade,
 listing_id uuid not null references public.listings(id) on delete cascade,
 rating smallint not null check(rating between 1 and 5),
 note text not null default '' check(char_length(note)<=500),
 created_at timestamptz not null default now(),
 unique(reviewer_id,listing_id),check(reviewer_id<>reviewed_id)
);
alter table public.profiles enable row level security;
alter table public.listings enable row level security;
alter table public.matches enable row level security;
alter table public.conversations enable row level security;
alter table public.messages enable row level security;
alter table public.reports enable row level security;
alter table public.blocks enable row level security;
alter table public.reviews enable row level security;
drop policy if exists "profiles read authenticated" on public.profiles;
create policy "profiles read own or public" on public.profiles
 for select to authenticated using (auth.uid() = id or is_public = true);
create policy "profile insert own" on public.profiles for insert to authenticated with check(auth.uid()=id);
create policy "profile update own" on public.profiles for update to authenticated using(auth.uid()=id) with check(auth.uid()=id);
create policy "listings read open or owned" on public.listings for select to authenticated using(status='open' or owner_id=auth.uid());
create policy "listing insert own" on public.listings for insert to authenticated with check(owner_id=auth.uid());
create policy "listing update own" on public.listings for update to authenticated using(owner_id=auth.uid()) with check(owner_id=auth.uid());
create policy "listing delete own" on public.listings for delete to authenticated using(owner_id=auth.uid());
create policy "matches visible to listing owners" on public.matches for select to authenticated using(
 exists(select 1 from public.listings l where l.id=request_id and l.owner_id=auth.uid())
 or exists(select 1 from public.listings l where l.id=offer_id and l.owner_id=auth.uid())
);
-- Evaluate block relationships without exposing the private blocks table.
create or replace function public.sanad_users_blocked(user_a uuid, user_b uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $sanad$
  select exists (
    select 1 from public.blocks b
    where (b.blocker_id = user_a and b.blocked_id = user_b)
       or (b.blocker_id = user_b and b.blocked_id = user_a)
  );
$sanad$;
revoke all on function public.sanad_users_blocked(uuid, uuid) from public;
grant execute on function public.sanad_users_blocked(uuid, uuid) to authenticated;

drop policy if exists "conversation participants read" on public.conversations;
create policy "conversation participants read" on public.conversations for select to authenticated using(
 auth.uid() in (participant_a, participant_b)
 and not public.sanad_users_blocked(participant_a, participant_b)
);
drop policy if exists "conversation participants create" on public.conversations;
create policy "conversation participants create" on public.conversations
 for insert to authenticated with check (
   auth.uid() in (participant_a, participant_b)
   and exists (
     select 1 from public.listings l
     where l.id = listing_id
       and l.owner_id in (participant_a, participant_b)
       and l.status in ('open', 'matched', 'in_progress')
   )
   and not public.sanad_users_blocked(participant_a, participant_b)
 );
drop policy if exists "message participants read" on public.messages;
create policy "message participants read" on public.messages for select to authenticated using(
 exists(
   select 1 from public.conversations c
   where c.id = conversation_id
     and auth.uid() in (c.participant_a, c.participant_b)
     and not public.sanad_users_blocked(c.participant_a, c.participant_b)
 )
);
drop policy if exists "message sender insert" on public.messages;
create policy "message sender insert" on public.messages for insert to authenticated with check(
 sender_id = auth.uid()
 and exists(
   select 1 from public.conversations c
   where c.id = conversation_id
     and auth.uid() in (c.participant_a, c.participant_b)
     and not public.sanad_users_blocked(c.participant_a, c.participant_b)
 )
);
create policy "report own insert" on public.reports for insert to authenticated with check(reporter_id=auth.uid());
create policy "report own read" on public.reports for select to authenticated using(reporter_id=auth.uid());
create policy "block owner control" on public.blocks for all to authenticated using(blocker_id=auth.uid()) with check(blocker_id=auth.uid());
create policy "reviews read authenticated" on public.reviews for select to authenticated using(true);
-- Restrict review insertion to a trusted server/RPC after verifying completed collaboration before launch.


-- Public visitors may browse open community listings without creating an account.
create policy "public read open listings" on public.listings
  for select to anon using (status = 'open');

-- Create the member profile automatically after email/social sign-up.
-- This keeps listings.owner_id valid without requiring a privileged client key.
create or replace function public.handle_new_sanad_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    coalesce(nullif(trim(new.raw_user_meta_data ->> 'display_name'), ''), 'عضو سند')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_sanad_auth_user_created on auth.users;
create trigger on_sanad_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_sanad_user();
