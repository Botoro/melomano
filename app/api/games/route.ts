import { getDb } from "@/lib/db";
import { getProfileId } from "@/lib/session";
import { isUuid, isValidInt, shuffle } from "@/lib/game";
import { json } from "@/lib/http";

export async function GET() {
  const profileId = await getProfileId();
  if (!profileId) return json({ error: "No autenticado" }, 401);

  const db = getDb();
  const { data, error } = await db
    .from("games")
    .select("id, status, levels, initial_cards, failures, max_failures, created_at, playlists(name)")
    .eq("user_id", profileId)
    .order("created_at", { ascending: false });
  if (error) return json({ error: error.message }, 500);

  if (data.length === 0) return json({ games: [] });

  const { data: placedTracks, error: placedTracksError } = await db
    .from("game_tracks")
    .select("game_id")
    .in("game_id", data.map((game) => game.id))
    .eq("is_initial", false)
    .not("position", "is", null);
  if (placedTracksError) return json({ error: placedTracksError.message }, 500);

  const hitsByGame = new Map<string, number>();
  for (const track of placedTracks) {
    hitsByGame.set(track.game_id, (hitsByGame.get(track.game_id) ?? 0) + 1);
  }

  return json({
    games: data.map((game) => ({ ...game, hits: hitsByGame.get(game.id) ?? 0 })),
  });
}

export async function POST(request: Request) {
  const profileId = await getProfileId();
  if (!profileId) return json({ error: "No autenticado" }, 401);

  const body = await request.json().catch(() => null);
  const playlistId = body?.playlistId;
  const { levels, maxFailures, initialCards } = body ?? {};

  if (typeof playlistId !== "string" || !isUuid(playlistId)) {
    return json({ error: "Playlist no válida" }, 400);
  }
  if (!isValidInt(levels, 1, 200)) return json({ error: "Niveles: entre 1 y 200" }, 400);
  if (!isValidInt(maxFailures, 1, 20)) return json({ error: "Fallos máximos: entre 1 y 20" }, 400);
  if (!isValidInt(initialCards, 1, 20)) return json({ error: "Cartas iniciales: entre 1 y 20" }, 400);

  const db = getDb();
  const { data: playlist } = await db
    .from("playlists")
    .select("id")
    .eq("id", playlistId)
    .eq("user_id", profileId)
    .maybeSingle();
  if (!playlist) return json({ error: "Playlist no encontrada" }, 404);

  const { data: tracks, error: tracksError } = await db
    .from("tracks")
    .select("id, year")
    .eq("playlist_id", playlistId);
  if (tracksError) return json({ error: tracksError.message }, 500);

  const needed = levels + initialCards;
  if (tracks.length < needed) {
    return json(
      { error: `La playlist tiene ${tracks.length} canciones y se necesitan ${needed}` },
      400,
    );
  }

  const picked = shuffle(tracks);
  const initial = picked
    .slice(0, initialCards)
    .sort((a, b) => a.year - b.year);
  const pending = picked.slice(initialCards, needed);

  const { data: game, error: gameError } = await db
    .from("games")
    .insert({
      user_id: profileId,
      playlist_id: playlistId,
      mode: "ordering",
      levels,
      max_failures: maxFailures,
      initial_cards: initialCards,
    })
    .select("id")
    .single();
  if (gameError) return json({ error: gameError.message }, 500);

  const rows = [
    ...initial.map((track, position) => ({
      game_id: game.id,
      track_id: track.id,
      position,
      is_initial: true,
      is_revealed: true,
    })),
    ...pending.map((track) => ({
      game_id: game.id,
      track_id: track.id,
      position: null,
      is_initial: false,
      is_revealed: false,
    })),
  ];

  const { error: rowsError } = await db.from("game_tracks").insert(rows);
  if (rowsError) {
    await db.from("games").delete().eq("id", game.id);
    return json({ error: rowsError.message }, 500);
  }

  return json({ gameId: game.id }, 201);
}
