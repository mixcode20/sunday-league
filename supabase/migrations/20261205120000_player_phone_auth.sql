-- Player sign-in by phone (Twilio Verify OTP).
--
-- A player name is claimed once by a verified phone number and stays tied to
-- it until an organiser unlinks it. Every player action (joining a slot,
-- leaving, voting) then requires a signed-in session for that player. The
-- organiser PIN still overrides everything.
--
-- Phone numbers are personal data: they are only ever read server-side and
-- never selected into anything sent to the browser.

alter table public.players add column if not exists phone_e164 text;
alter table public.players add column if not exists phone_verified_at timestamptz;
alter table public.players add column if not exists avatar_url text;

-- One number claims one player.
create unique index if not exists players_phone_unique_idx
  on public.players (phone_e164)
  where phone_e164 is not null;

-- A session starts when a number passes OTP. player_id stays null until that
-- number claims or creates a player. Only a SHA-256 of the cookie token is
-- stored, so a database leak does not hand out live sessions.
create table if not exists public.player_sessions (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique,
  phone_e164 text not null,
  player_id uuid references public.players(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);

create index if not exists player_sessions_player_idx
  on public.player_sessions (player_id);

create index if not exists player_sessions_phone_idx
  on public.player_sessions (phone_e164);

-- Every OTP send is logged so start can be rate limited per number and per IP.
-- Twilio Verify and Fraud Guard limit too; this stops us paying for abuse first.
create table if not exists public.auth_otp_requests (
  id uuid primary key default gen_random_uuid(),
  phone_e164 text not null,
  ip text,
  created_at timestamptz not null default now()
);

create index if not exists auth_otp_requests_phone_idx
  on public.auth_otp_requests (phone_e164, created_at desc);

create index if not exists auth_otp_requests_ip_idx
  on public.auth_otp_requests (ip, created_at desc);

-- Same lockdown as every other table: no anon access, server-only via the
-- service role.
alter table public.player_sessions enable row level security;
alter table public.auth_otp_requests enable row level security;

-- Profile photos. Public to read so <img> tags work; only the server writes,
-- because storage.objects has RLS on and no policy grants anon inserts.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 524288, array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do nothing;
