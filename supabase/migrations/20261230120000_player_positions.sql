-- Self-declared positions, set by a signed-in player in Edit profile.
-- Primary is required in the UI but nullable here: existing players have none
-- until they set it. Secondary is optional and can't repeat the primary.

alter table public.players add column if not exists primary_position text;
alter table public.players add column if not exists secondary_position text;

alter table public.players drop constraint if exists players_primary_position_check;
alter table public.players add constraint players_primary_position_check
  check (primary_position is null or primary_position in ('def', 'mid', 'wide', 'att'));

alter table public.players drop constraint if exists players_secondary_position_check;
alter table public.players add constraint players_secondary_position_check
  check (
    secondary_position is null
    or (
      secondary_position in ('def', 'mid', 'wide', 'att')
      and primary_position is not null
      and secondary_position <> primary_position
    )
  );
