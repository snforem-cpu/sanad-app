
-- SANAD domain schema for PostgreSQL on Nhost.
-- Application IDs remain text to preserve the existing API data contract.
-- Authentication identities and sessions are owned by Nhost Auth.
CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS listings (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL DEFAULT (to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')),
  updated_at TEXT,
  owner_id TEXT NOT NULL,
  owner_name TEXT,
  post_type TEXT CHECK (post_type IS NULL OR post_type IN ('request','offer','question')),
  kind TEXT NOT NULL CHECK (kind IN ('request','offer')),
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  category TEXT NOT NULL,
  skills_json TEXT NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(skills_json::jsonb) IS NOT NULL),
  city TEXT NOT NULL,
  remote INTEGER NOT NULL CHECK (remote IN (0,1)),
  availability TEXT NOT NULL,
  terms TEXT NOT NULL,
  created_at_value TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','completed'))
);

CREATE TABLE IF NOT EXISTS replies (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL DEFAULT (to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')),
  updated_at TEXT,
  listing_id TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  owner_name TEXT,
  body TEXT NOT NULL,
  created_at_value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS interactions (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL DEFAULT (to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')),
  target_type TEXT NOT NULL CHECK (target_type IN ('listing','reply')),
  target_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  reaction_type TEXT NOT NULL CHECK (reaction_type IN ('like','endorse')),
  UNIQUE (target_type,target_id,user_id,reaction_type)
);

CREATE TABLE IF NOT EXISTS question_followers (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL DEFAULT (to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')),
  listing_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  UNIQUE (listing_id,user_id)
);

CREATE TABLE IF NOT EXISTS conversations (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL DEFAULT (to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')),
  updated_at TEXT,
  listing_id TEXT NOT NULL,
  listing_title TEXT NOT NULL,
  participant_ids_json TEXT NOT NULL CHECK (jsonb_typeof(participant_ids_json::jsonb) IS NOT NULL),
  participant_one_id TEXT,
  participant_two_id TEXT,
  created_at_value TEXT NOT NULL,
  updated_at_value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL DEFAULT (to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')),
  conversation_id TEXT NOT NULL,
  sender_id TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at_value TEXT NOT NULL,
  delivered_at TEXT,
  read_at TEXT
);

CREATE TABLE IF NOT EXISTS user_presence (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL DEFAULT (to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')),
  user_id TEXT NOT NULL UNIQUE,
  last_seen_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS reports (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL DEFAULT (to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')),
  reporter_id TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  target_owner_id TEXT NOT NULL,
  reason TEXT NOT NULL,
  details TEXT,
  status TEXT NOT NULL,
  created_at_value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS user_blocks (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL DEFAULT (to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')),
  blocker_id TEXT NOT NULL,
  blocked_id TEXT NOT NULL,
  created_at_value TEXT NOT NULL,
  UNIQUE (blocker_id,blocked_id),
  CHECK (blocker_id <> blocked_id)
);

CREATE TABLE IF NOT EXISTS collaborations (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL DEFAULT (to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')),
  updated_at TEXT,
  listing_id TEXT NOT NULL,
  listing_title TEXT NOT NULL,
  listing_type TEXT,
  requester_id TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  updated_by TEXT,
  requester_completed INTEGER CHECK (requester_completed IS NULL OR requester_completed IN (0,1)),
  owner_completed INTEGER CHECK (owner_completed IS NULL OR owner_completed IN (0,1)),
  status TEXT NOT NULL CHECK (status IN ('proposed','in_progress','completed','cancelled')),
  started_at TEXT NOT NULL,
  updated_at_value TEXT NOT NULL,
  completed_at TEXT
);

CREATE TABLE IF NOT EXISTS reviews (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL DEFAULT (to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')),
  collaboration_id TEXT NOT NULL,
  reviewer_id TEXT NOT NULL,
  reviewed_user_id TEXT NOT NULL,
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment TEXT,
  created_at_value TEXT NOT NULL,
  UNIQUE (collaboration_id,reviewer_id)
);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL DEFAULT (to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')),
  recipient_id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  is_read INTEGER NOT NULL DEFAULT 0 CHECK (is_read IN (0,1)),
  created_at_value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS social_posts (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL DEFAULT (to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')),
  updated_at TEXT,
  owner_id TEXT NOT NULL,
  owner_name TEXT NOT NULL,
  owner_type TEXT NOT NULL DEFAULT 'member',
  body TEXT,
  media_id TEXT NOT NULL DEFAULT '',
  media_type TEXT NOT NULL DEFAULT '',
  media_keys_json TEXT NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(media_keys_json::jsonb) IS NOT NULL),
  created_at_value TEXT NOT NULL,
  shared_post_id TEXT,
  owner_city TEXT
);

CREATE TABLE IF NOT EXISTS social_follows (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL DEFAULT (to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')),
  owner_id TEXT NOT NULL,
  follower_id TEXT NOT NULL,
  created_at_value TEXT NOT NULL,
  UNIQUE (owner_id,follower_id),
  CHECK (owner_id <> follower_id)
);

CREATE TABLE IF NOT EXISTS social_reactions (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL DEFAULT (to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')),
  post_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  UNIQUE (post_id,user_id)
);

CREATE TABLE IF NOT EXISTS social_comments (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL DEFAULT (to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')),
  post_id TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  owner_name TEXT NOT NULL,
  owner_type TEXT NOT NULL DEFAULT 'member',
  body TEXT,
  created_at_value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS user_profiles (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL DEFAULT (to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')),
  updated_at TEXT,
  user_id TEXT NOT NULL UNIQUE,
  username TEXT ,
  display_name TEXT NOT NULL,
  bio TEXT,
  city TEXT NOT NULL DEFAULT '',
  interests TEXT,
  website TEXT NOT NULL DEFAULT '',
  avatar_id TEXT NOT NULL DEFAULT '',
  cover_id TEXT NOT NULL DEFAULT '',
  phone TEXT,
  email TEXT,
  pinned_post_id TEXT
);

CREATE TABLE IF NOT EXISTS username_aliases (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL DEFAULT (to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')),
  username TEXT ,
  user_id TEXT NOT NULL,
  created_at_value TEXT NOT NULL,
  UNIQUE (username)
);

CREATE TABLE IF NOT EXISTS feed_events (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL DEFAULT (to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')),
  user_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  owner_id TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '',
  topics TEXT NOT NULL DEFAULT '',
  created_at_value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS support_tickets (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL DEFAULT (to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')),
  updated_at TEXT,
  ticket_number TEXT NOT NULL,
  source_report_id TEXT,
  requester_id TEXT NOT NULL,
  requester_name TEXT,
  category TEXT NOT NULL CHECK (category IN ('report','complaint','technical','suggestion')),
  subject TEXT NOT NULL,
  details TEXT NOT NULL,
  target_reference TEXT,
  status TEXT NOT NULL CHECK (status IN ('new','in_progress','waiting_user','resolved','closed')),
  created_at_value TEXT NOT NULL,
  updated_at_value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS support_messages (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL DEFAULT (to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')),
  ticket_id TEXT NOT NULL,
  sender_type TEXT NOT NULL CHECK (sender_type IN ('user','admin')),
  sender_id TEXT,
  body TEXT NOT NULL,
  created_at_value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS support_events (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL DEFAULT (to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')),
  ticket_id TEXT NOT NULL,
  actor_type TEXT NOT NULL CHECK (actor_type IN ('user','admin','system')),
  actor_id TEXT,
  event_type TEXT NOT NULL,
  details TEXT,
  created_at_value TEXT NOT NULL
);

-- Query indexes corresponding to current runtime access patterns and source schema.
CREATE INDEX IF NOT EXISTS listings_created_idx ON listings(created_at DESC);
CREATE INDEX IF NOT EXISTS listings_owner_created_idx ON listings(owner_id,created_at DESC);
CREATE INDEX IF NOT EXISTS listings_city_status_idx ON listings(city,status,created_at DESC);
CREATE INDEX IF NOT EXISTS replies_listing_created_idx ON replies(listing_id,created_at_value);
CREATE INDEX IF NOT EXISTS interactions_target_idx ON interactions(target_type,target_id);
CREATE INDEX IF NOT EXISTS question_followers_listing_idx ON question_followers(listing_id);
CREATE INDEX IF NOT EXISTS question_followers_user_idx ON question_followers(user_id);
CREATE INDEX IF NOT EXISTS conversations_listing_idx ON conversations(listing_id);
CREATE INDEX IF NOT EXISTS conversations_participant_one_idx ON conversations(participant_one_id);
CREATE INDEX IF NOT EXISTS conversations_participant_two_idx ON conversations(participant_two_id);
CREATE UNIQUE INDEX IF NOT EXISTS conversations_pair_listing_unique
  ON conversations(listing_id,participant_one_id,participant_two_id)
  WHERE participant_one_id IS NOT NULL AND participant_two_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS messages_conversation_created_idx ON messages(conversation_id,created_at_value);
CREATE INDEX IF NOT EXISTS user_blocks_blocked_idx ON user_blocks(blocked_id);
CREATE INDEX IF NOT EXISTS user_blocks_blocker_idx ON user_blocks(blocker_id);
CREATE INDEX IF NOT EXISTS reports_reporter_target_idx ON reports(reporter_id,target_type,target_id);
CREATE INDEX IF NOT EXISTS collaborations_listing_idx ON collaborations(listing_id);
CREATE INDEX IF NOT EXISTS collaborations_requester_idx ON collaborations(requester_id);
CREATE INDEX IF NOT EXISTS collaborations_owner_idx ON collaborations(owner_id);
CREATE UNIQUE INDEX IF NOT EXISTS collaborations_active_pair_unique
  ON collaborations(listing_id,requester_id)
  WHERE status IN ('proposed','in_progress');
CREATE INDEX IF NOT EXISTS reviews_reviewed_user_idx ON reviews(reviewed_user_id);
CREATE INDEX IF NOT EXISTS notifications_recipient_created_idx ON notifications(recipient_id,created_at_value DESC);
CREATE INDEX IF NOT EXISTS notifications_recipient_read_idx ON notifications(recipient_id,is_read);
CREATE INDEX IF NOT EXISTS social_posts_owner_created_idx ON social_posts(owner_id,created_at DESC);
CREATE INDEX IF NOT EXISTS social_follows_follower_idx ON social_follows(follower_id);
CREATE INDEX IF NOT EXISTS social_posts_shared_post_idx ON social_posts(shared_post_id);
CREATE INDEX IF NOT EXISTS social_comments_post_created_idx ON social_comments(post_id,created_at_value);
CREATE INDEX IF NOT EXISTS username_aliases_user_idx ON username_aliases(user_id);
CREATE INDEX IF NOT EXISTS feed_events_user_created_idx ON feed_events(user_id,created_at_value DESC);
CREATE INDEX IF NOT EXISTS feed_events_owner_target_idx ON feed_events(owner_id,target_type,target_id);
CREATE INDEX IF NOT EXISTS support_tickets_requester_idx ON support_tickets(requester_id);
CREATE INDEX IF NOT EXISTS support_tickets_status_idx ON support_tickets(status);
CREATE INDEX IF NOT EXISTS support_tickets_number_idx ON support_tickets(ticket_number);
CREATE INDEX IF NOT EXISTS support_messages_ticket_idx ON support_messages(ticket_id,created_at_value);
CREATE INDEX IF NOT EXISTS support_events_ticket_idx ON support_events(ticket_id,created_at_value);

-- Internal backend reliability and security tables.
-- These are not user-facing SANAD features; they make the replacement API safe to retry,
-- rate-limit, deliver notifications, reserve usernames atomically and authorize B2 uploads.

CREATE TABLE IF NOT EXISTS username_reservations (
  username TEXT PRIMARY KEY ,
  user_id TEXT NOT NULL,
  reservation_type TEXT NOT NULL CHECK (reservation_type IN ('current','alias')),
  created_at TEXT NOT NULL DEFAULT (to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
);
CREATE INDEX IF NOT EXISTS username_reservations_user_idx ON username_reservations(user_id);

CREATE TABLE IF NOT EXISTS notification_outbox (
  id TEXT PRIMARY KEY,
  recipient_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  payload_json TEXT NOT NULL CHECK (jsonb_typeof(payload_json::jsonb) IS NOT NULL),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','processing','sent','failed')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  available_at TEXT NOT NULL,
  last_error TEXT,
  created_at TEXT NOT NULL DEFAULT (to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')),
  updated_at TEXT NOT NULL,
  sent_at TEXT
);
CREATE INDEX IF NOT EXISTS notification_outbox_pending_idx ON notification_outbox(status,available_at,created_at);

CREATE TABLE IF NOT EXISTS api_rate_limits (
  bucket_key TEXT NOT NULL,
  window_start TEXT NOT NULL,
  request_count INTEGER NOT NULL DEFAULT 0 CHECK (request_count >= 0),
  expires_at TEXT NOT NULL,
  PRIMARY KEY (bucket_key,window_start)
);
CREATE INDEX IF NOT EXISTS api_rate_limits_expiry_idx ON api_rate_limits(expires_at);

CREATE TABLE IF NOT EXISTS idempotency_keys (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  route TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  response_status INTEGER,
  response_body_json TEXT CHECK (response_body_json IS NULL OR jsonb_typeof(response_body_json::jsonb) IS NOT NULL),
  created_at TEXT NOT NULL DEFAULT (to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')),
  expires_at TEXT NOT NULL,
  UNIQUE (user_id,route,idempotency_key)
);
CREATE INDEX IF NOT EXISTS idempotency_expiry_idx ON idempotency_keys(expires_at);

CREATE TABLE IF NOT EXISTS media_upload_intents (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  purpose TEXT NOT NULL CHECK (purpose IN ('post','avatar','cover')),
  object_key TEXT NOT NULL UNIQUE,
  content_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL CHECK (size_bytes > 0),
  status TEXT NOT NULL DEFAULT 'issued' CHECK (status IN ('issued','attached','deleted','expired')),
  attached_resource_type TEXT,
  attached_resource_id TEXT,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')),
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS media_upload_intents_user_idx ON media_upload_intents(user_id,status,created_at);
CREATE INDEX IF NOT EXISTS media_upload_intents_expiry_idx ON media_upload_intents(status,expires_at);

CREATE TABLE IF NOT EXISTS push_subscriptions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  token TEXT NOT NULL UNIQUE,
  platform TEXT NOT NULL DEFAULT 'web' CHECK (platform IN ('web','android','ios')),
  created_at TEXT NOT NULL DEFAULT (to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')),
  updated_at TEXT NOT NULL,
  last_seen_at TEXT
);
CREATE INDEX IF NOT EXISTS push_subscriptions_user_idx ON push_subscriptions(user_id);

CREATE TABLE IF NOT EXISTS background_jobs (
  id TEXT PRIMARY KEY,
  job_type TEXT NOT NULL,
  payload_json TEXT NOT NULL CHECK (jsonb_typeof(payload_json::jsonb) IS NOT NULL),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','processing','completed','failed')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  run_after TEXT NOT NULL,
  last_error TEXT,
  created_at TEXT NOT NULL DEFAULT (to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')),
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS background_jobs_due_idx ON background_jobs(status,run_after,created_at);


-- Nhost Auth owns credentials and sessions. Create the SANAD profile on signup.
CREATE UNIQUE INDEX IF NOT EXISTS username_unique ON user_profiles (lower(username)) WHERE username IS NOT NULL AND username <> '';
CREATE UNIQUE INDEX IF NOT EXISTS username_aliases_casefold_unique ON username_aliases (lower(username)) WHERE username IS NOT NULL AND username <> '';
CREATE UNIQUE INDEX IF NOT EXISTS username_reservations_casefold_unique ON username_reservations (lower(username));
CREATE OR REPLACE FUNCTION public.sanad_create_profile_for_auth_user() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE generated_username text; generated_name text;
BEGIN
  generated_username := 'member_' || left(replace(NEW.id::text, '-', ''), 8);
  generated_name := COALESCE(NULLIF(NEW.display_name, ''), 'عضو سند');
  INSERT INTO public.user_profiles (id,user_id,username,display_name,city,website,avatar_id,cover_id,email)
  VALUES (NEW.id::text,NEW.id::text,generated_username,generated_name,'','','','',NEW.email)
  ON CONFLICT (user_id) DO NOTHING;
  INSERT INTO public.username_reservations(username,user_id,reservation_type)
  VALUES (generated_username,NEW.id::text,'current') ON CONFLICT DO NOTHING;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS sanad_auth_user_profile_after_insert ON auth.users;
CREATE TRIGGER sanad_auth_user_profile_after_insert AFTER INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION public.sanad_create_profile_for_auth_user();
