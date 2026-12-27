import "server-only";
import { getDb } from "@/lib/db";
import { clipStartMs } from "@/lib/game";

export type GameRow = {
  id: string;
  status: "playing" | "won" | "lost";
  levels: number;
  initial_cards: number;
  max_failures: number;
  failures: number;
};

export type TrackInfo = {
  spotify_track_id: string;
  name: string;
  artist: string;
  year: number;
  duration_ms: number;
  image_url: string | null;
};

export type GameTrackRow = {
  id: string;
  position: number | null;
  is_initial: boolean;
  is_revealed: boolean;
  is_current: boolean;
  tracks: TrackInfo;
};

export async function loadOwnedGame(gameId: string, profileId: string) {
  const { data, error } = await getDb()
    .from("games")
    .select("id, status, levels, initial_cards, max_failures, failures")
    .eq("id", gameId)
    .eq("user_id", profileId)
    .maybeSingle<GameRow>();
  if (error) throw error;
  return data;
}

export async function loadGameTracks(gameId: string): Promise<GameTrackRow[]> {
  const { data, error } = await getDb()
    .from("game_tracks")
    .select(
      "id, position, is_initial, is_revealed, is_current, tracks(spotify_track_id, name, artist, year, duration_ms, image_url)",
    )
    .eq("game_id", gameId)
    .returns<GameTrackRow[]>();
  if (error) throw error;
  return data;
}

export function boardOf(rows: GameTrackRow[]) {
  return rows
    .filter((r) => r.is_revealed && r.position !== null)
    .sort((a, b) => a.position! - b.position!);
}

export async function pendingCount(gameId: string): Promise<number> {
  const { count, error } = await getDb()
    .from("game_tracks")
    .select("id", { count: "exact", head: true })
    .eq("game_id", gameId)
    .eq("is_revealed", false)
    .eq("is_current", false);
  if (error) throw error;
  return count ?? 0;
}

export function clipOf(row: GameTrackRow) {
  return {
    id: row.id,
    spotifyTrackId: row.tracks.spotify_track_id,
    startMs: clipStartMs(row.id, row.tracks.duration_ms),
  };
}

export function toPublicState(game: GameRow, rows: GameTrackRow[], pending: number) {
  const board = boardOf(rows).map((r) => ({
    id: r.id,
    name: r.tracks.name,
    artist: r.tracks.artist,
    year: r.tracks.year,
    imageUrl: r.tracks.image_url,
    spotifyTrackId: r.tracks.spotify_track_id,
    startMs: clipStartMs(r.id, r.tracks.duration_ms),
  }));
  const discarded = rows
    .filter((r) => r.is_revealed && r.position === null)
    .map((r) => ({
      id: r.id,
      name: r.tracks.name,
      artist: r.tracks.artist,
      year: r.tracks.year,
      imageUrl: r.tracks.image_url,
    }));
  const current = rows.find((r) => r.is_current);

  return {
    game: {
      id: game.id,
      status: game.status,
      levels: game.levels,
      initialCards: game.initial_cards,
      maxFailures: game.max_failures,
      failures: game.failures,
    },
    board,
    discarded,
    pending,
    current: current ? clipOf(current) : null,
  };
}
