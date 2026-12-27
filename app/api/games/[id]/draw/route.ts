import { getDb } from "@/lib/db";
import { getProfileId } from "@/lib/session";
import { isUuid } from "@/lib/game";
import { json } from "@/lib/http";
import { clipOf, loadOwnedGame, type GameTrackRow } from "@/lib/game-state";

type Params = { params: Promise<{ id: string }> };

// Saca una canción pendiente al azar. Si ya hay una activa (p. ej. tras reabrir la app), devuelve esa misma.
export async function POST(_request: Request, { params }: Params) {
  const profileId = await getProfileId();
  if (!profileId) return json({ error: "No autenticado" }, 401);

  const { id } = await params;
  if (!isUuid(id)) return json({ error: "Partida no encontrada" }, 404);

  const game = await loadOwnedGame(id, profileId);
  if (!game) return json({ error: "Partida no encontrada" }, 404);
  if (game.status !== "playing") return json({ error: "La partida ya terminó" }, 409);

  const db = getDb();
  const select = "id, tracks(spotify_track_id, name, artist, year, duration_ms)";

  const { data: active } = await db
    .from("game_tracks")
    .select(select)
    .eq("game_id", id)
    .eq("is_current", true)
    .maybeSingle<GameTrackRow>();
  if (active) {
    return json({ current: clipOf(active) });
  }

  const { data: pending, error: pendingError } = await db
    .from("game_tracks")
    .select(select)
    .eq("game_id", id)
    .eq("is_revealed", false)
    .eq("is_current", false)
    .returns<GameTrackRow[]>();
  if (pendingError) return json({ error: pendingError.message }, 500);

  if (pending.length === 0) {
    await db.from("games").update({ status: "won" }).eq("id", id);
    return json({ error: "No quedan canciones", status: "won" }, 409);
  }

  const pick = pending[Math.floor(Math.random() * pending.length)];
  const { data: claimed, error: claimError } = await db
    .from("game_tracks")
    .update({ is_current: true })
    .eq("id", pick.id)
    .eq("is_current", false)
    .select("id")
    .maybeSingle();
  if (claimError) return json({ error: claimError.message }, 500);
  if (!claimed) return json({ error: "Otra jugada está en curso, reintenta" }, 409);

  return json({ current: clipOf(pick) });
}
