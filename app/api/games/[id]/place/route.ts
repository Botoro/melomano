import { getDb } from "@/lib/db";
import { getProfileId } from "@/lib/session";
import { isCorrectSlot, isUuid, isValidInt } from "@/lib/game";
import { json } from "@/lib/http";
import {
  boardOf,
  loadGameTracks,
  loadOwnedGame,
  pendingCount,
} from "@/lib/game-state";

type Params = { params: Promise<{ id: string }> };

// Coloca la canción activa en el hueco elegido y valida contra su año real.
export async function POST(request: Request, { params }: Params) {
  const profileId = await getProfileId();
  if (!profileId) return json({ error: "No autenticado" }, 401);

  const { id } = await params;
  if (!isUuid(id)) return json({ error: "Partida no encontrada" }, 404);

  const game = await loadOwnedGame(id, profileId);
  if (!game) return json({ error: "Partida no encontrada" }, 404);
  if (game.status !== "playing") return json({ error: "La partida ya terminó" }, 409);

  const body = await request.json().catch(() => null);
  const rows = await loadGameTracks(id);
  const board = boardOf(rows);

  if (!isValidInt(body?.position, 0, board.length)) {
    return json({ error: "Posición no válida" }, 400);
  }
  const index: number = body.position;

  const current = rows.find((r) => r.is_current);
  if (!current) return json({ error: "No hay canción activa" }, 409);

  const db = getDb();
  const reveal = {
    name: current.tracks.name,
    artist: current.tracks.artist,
    year: current.tracks.year,
    imageUrl: current.tracks.image_url,
  };
  const correct = isCorrectSlot(
    board.map((r) => ({ id: r.id, year: r.tracks.year })),
    index,
    current.tracks.year,
  );

  if (correct) {
    const order = [...board.slice(0, index), current, ...board.slice(index)];
    const updates = order.map((row, position) =>
      db
        .from("game_tracks")
        .update(
          row.id === current.id
            ? { position, is_revealed: true, is_current: false }
            : { position },
        )
        .eq("id", row.id),
    );
    const results = await Promise.all(updates);
    const failed = results.find((r) => r.error);
    if (failed?.error) return json({ error: failed.error.message }, 500);

    const remaining = await pendingCount(id);
    const timelineSize = board.length + 1;
    const won = remaining === 0 || timelineSize >= game.levels;
    if (won) {
      await db.from("games").update({ status: "won" }).eq("id", id);
    }
    return json({
      correct: true,
      reveal,
      failures: game.failures,
      status: won ? "won" : "playing",
    });
  }

  const { error: discardError } = await db
    .from("game_tracks")
    .update({ position: null, is_revealed: true, is_current: false })
    .eq("id", current.id);
  if (discardError) return json({ error: discardError.message }, 500);

  const failures = game.failures + 1;
  const remaining = await pendingCount(id);
  let status: "playing" | "won" | "lost" = "playing";
  if (failures >= game.max_failures) status = "lost";
  else if (remaining === 0) status = "won";

  await db.from("games").update({ failures, status }).eq("id", id);

  return json({ correct: false, reveal, failures, status });
}
