import { getDb } from "@/lib/db";
import { json } from "@/lib/http";

export async function GET() {
  const { data: playlists, error } = await getDb()
    .from("public_playlists")
    .select("id, name, image_url")
    .order("name", { ascending: true });

  if (error) return json({ error: "No se pudieron cargar las playlists públicas." }, 500);
  return json({
    playlists: (playlists ?? []).map((playlist) => ({
      id: playlist.id,
      name: playlist.name,
      image: playlist.image_url,
    })),
  });
}
