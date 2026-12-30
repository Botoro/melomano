create table if not exists hitster.group_playlist_history (
  user_id uuid not null references hitster.profiles(id) on delete cascade,
  playlist_id uuid not null references hitster.playlists(id) on delete cascade,
  last_played_at timestamptz not null default now(),
  primary key(user_id, playlist_id)
);

create index if not exists idx_group_playlist_history_user_recent
  on hitster.group_playlist_history(user_id, last_played_at desc);

grant all on table hitster.group_playlist_history to postgres, service_role;
grant select, insert, update, delete on table hitster.group_playlist_history to authenticated;
grant select on table hitster.group_playlist_history to anon;
