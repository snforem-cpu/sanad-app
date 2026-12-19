-- SANAD security migration: profile visibility and blocked conversations.
-- Safe to apply to an existing Supabase project.

alter table public.profiles
  add column if not exists is_public boolean not null default false;

drop policy if exists "profiles read authenticated" on public.profiles;
drop policy if exists "profiles read own or public" on public.profiles;
create policy "profiles read own or public" on public.profiles
  for select to authenticated
  using (auth.uid() = id or is_public = true);

drop policy if exists "conversation participants read" on public.conversations;
create policy "conversation participants read" on public.conversations
  for select to authenticated
  using (
    auth.uid() in (participant_a, participant_b)
    and not exists (
      select 1 from public.blocks b
      where (b.blocker_id = participant_a and b.blocked_id = participant_b)
         or (b.blocker_id = participant_b and b.blocked_id = participant_a)
    )
  );

drop policy if exists "conversation participants create" on public.conversations;
create policy "conversation participants create" on public.conversations
  for insert to authenticated
  with check (
    auth.uid() in (participant_a, participant_b)
    and exists (
      select 1 from public.listings l
      where l.id = listing_id
        and l.owner_id in (participant_a, participant_b)
        and l.status in ('open', 'matched', 'in_progress')
    )
    and not exists (
      select 1 from public.blocks b
      where (b.blocker_id = participant_a and b.blocked_id = participant_b)
         or (b.blocker_id = participant_b and b.blocked_id = participant_a)
    )
  );

drop policy if exists "message participants read" on public.messages;
create policy "message participants read" on public.messages
  for select to authenticated
  using (
    exists (
      select 1 from public.conversations c
      where c.id = conversation_id
        and auth.uid() in (c.participant_a, c.participant_b)
        and not exists (
          select 1 from public.blocks b
          where (b.blocker_id = c.participant_a and b.blocked_id = c.participant_b)
             or (b.blocker_id = c.participant_b and b.blocked_id = c.participant_a)
        )
    )
  );

drop policy if exists "message sender insert" on public.messages;
create policy "message sender insert" on public.messages
  for insert to authenticated
  with check (
    sender_id = auth.uid()
    and exists (
      select 1 from public.conversations c
      where c.id = conversation_id
        and auth.uid() in (c.participant_a, c.participant_b)
        and not exists (
          select 1 from public.blocks b
          where (b.blocker_id = c.participant_a and b.blocked_id = c.participant_b)
             or (b.blocker_id = c.participant_b and b.blocked_id = c.participant_a)
        )
    )
  );
