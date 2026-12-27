import { getAccessToken } from "@/lib/session";
import { spotifyApi } from "@/lib/spotify/api";
import { json } from "@/lib/http";

type SpotifyPlaylistList = {
  items: ({ id: string; name: string; images?: { url: string }[] | null } | null)[];
};

const PRESETS = [
  { id: "2WQxrq5bmHMlVuzvtwwywV", name: "Hitster Clásico" },
  { id: "20kxyNTykQPlbmt15fiPqY", name: "Hitster Temazos" },
  { id: "0UY3oVANXRqflE5QjHhaH4", name: "Hitster - Summer Party Español" },
  { id: "1QY9CyIL36FDfzrwouPIPe", name: "Hitster - Latino" },
  { id: "2cT61hYCfIkwHAyVMwej9D", name: "Hitster - Rock en Español" },
  { id: "6VC9rrN0E9zseAZm9IrHic", name: "Hitster - Argentina" },
  { id: "1euXEmzcKZG6cnfapATEFD", name: "Hitster - Bingo - México" },
  
];

export async function GET() {
  const accessToken = await getAccessToken();
  if (!accessToken) return json({ error: "No autenticado" }, 401);

  const data = await spotifyApi<SpotifyPlaylistList>(accessToken, "/me/playlists?limit=50");
  const presets = await Promise.all(
    PRESETS.map(async (preset) => {
      try {
        const meta = await spotifyApi<{ images?: { url: string }[] | null }>(
          accessToken,
          `/playlists/${preset.id}?fields=images`,
        );
        return { ...preset, image: meta.images?.[0]?.url ?? null };
      } catch {
        return { ...preset, image: null };
      }
    }),
  );

  return json({
    presets,
    playlists: data.items
      .filter((p): p is NonNullable<typeof p> => Boolean(p))
      .map((p) => ({ id: p.id, name: p.name, image: p.images?.[0]?.url ?? null })),
  });
}
