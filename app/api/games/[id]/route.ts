import { getAccessToken, getProfileId } from "@/lib/session";
import { spotifyApi } from "@/lib/spotify/api";
import { isUuid } from "@/lib/game";
import { json } from "@/lib/http";
import { loadGameTracks, loadOwnedGame, pendingCount, toPublicState } from "@/lib/game-state";
import { getDb } from "@/lib/db";

export async function DELETE(_request: Request, { params }: Params) {
  const profileId = await getProfileId();
  if (!profileId) return json({ error: "No autenticado" }, 401);

  const { id } = await params;
  if (!isUuid(id)) return json({ error: "Partida no encontrada" }, 404);

  const { data, error } = await getDb()
    .from("games")
    .delete()
    .eq("id", id)
    .eq("user_id", profileId)
    .select("id");
  if (error) return json({ error: error.message }, 500);
  if (!data || data.length === 0) return json({ error: "Partida no encontrada" }, 404);

  return json({ deleted: true });
}

type Params = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Params) {
  const profileId = await getProfileId();
  if (!profileId) return json({ error: "No autenticado" }, 401);

  const { id } = await params;
  if (!isUuid(id)) return json({ error: "Partida no encontrada" }, 404);

  const game = await loadOwnedGame(id, profileId);
  if (!game) return json({ error: "Partida no encontrada" }, 404);

  const rows = await loadGameTracks(id);
  const { data: link } = await getDb()
    .from("games")
    .select("playlists(name, spotify_playlist_id)")
    .eq("id", id)
    .maybeSingle<{ playlists: { name: string; spotify_playlist_id: string } | null }>();

  const playlist = link?.playlists
    ? {
        name: link.playlists.name,
        image: await playlistImage(link.playlists.spotify_playlist_id),
      }
    : null;

  return json({ ...toPublicState(game, rows, await pendingCount(id)), playlist });
}

async function playlistImage(spotifyPlaylistId: string): Promise<string | null> {
  try {
    const accessToken = await getAccessToken();
    if (!accessToken) return null;
    const meta = await spotifyApi<{ images?: { url: string }[] | null }>(
      accessToken,
      `/playlists/${spotifyPlaylistId}?fields=images`,
    );
    return meta.images?.[0]?.url ?? null;
  } catch {
    return null;
  }
}
