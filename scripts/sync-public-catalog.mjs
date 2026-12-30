import { createClient } from "@supabase/supabase-js";

const args = new Set(process.argv.slice(2));
if (args.has("--help") || args.has("-h")) {
  console.log([
    "Uso:",
    "  npm run sync:public-catalog                 Vista previa sin modificar datos",
    "  npm run sync:public-catalog -- --apply      Copiar al catálogo público",
  ].join("\n"));
  process.exit(0);
}
if ([...args].some((arg) => arg !== "--apply")) {
  throw new Error("Opción desconocida. Usa --help para ver el uso.");
}
const applyChanges = args.has("--apply");

const SOURCE_USER_ID = "69828911-d92f-41ac-bcb1-52a7891f8bdc";
const PAGE_SIZE = 500;
const EXCLUDED_NAME_PARTS = [
  "aunque no sea conmigo",
  "mis raros gustos",
  "canutas",
  "the legacy of the beast",
  "my dream theater selection",
  "gira 2025",
  "guachupe",
];

const supabaseUrl = process.env.SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !serviceRoleKey) {
  throw new Error("Faltan SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY (.env.local)");
}

const db = createClient(supabaseUrl, serviceRoleKey, {
  db: { schema: "hitster" },
  auth: { persistSession: false, autoRefreshToken: false },
});

function isExcluded(name) {
  const normalized = name.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("es");
  return EXCLUDED_NAME_PARTS.some((part) => normalized.includes(part));
}

async function getAllRows(table, select, configure = (query) => query) {
  const rows = [];
  for (let start = 0; ; start += PAGE_SIZE) {
    let query = db.from(table).select(select);
    query = configure(query).range(start, start + PAGE_SIZE - 1);
    const { data, error } = await query;
    if (error) throw new Error(`No se pudo leer ${table}: ${error.message}`);
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE_SIZE) return rows;
  }
}

async function getSpotifyPlaylistCover(spotifyPlaylistId) {
  const playlistUrl = `https://open.spotify.com/playlist/${encodeURIComponent(spotifyPlaylistId)}`;
  const response = await fetch(
    `https://open.spotify.com/oembed?url=${encodeURIComponent(playlistUrl)}`,
  );
  if (!response.ok) return null;
  const data = await response.json();
  return typeof data.thumbnail_url === "string" ? data.thumbnail_url : null;
}

async function syncPlaylist(sourcePlaylist) {
  let imageUrl = sourcePlaylist.image_url;
  if (!imageUrl && sourcePlaylist.spotify_playlist_id) {
    try {
      imageUrl = await getSpotifyPlaylistCover(sourcePlaylist.spotify_playlist_id);
      if (imageUrl) {
        const { error } = await db
          .from("playlists")
          .update({ image_url: imageUrl })
          .eq("id", sourcePlaylist.id);
        if (error) {
          throw new Error(`No se pudo guardar la portada de "${sourcePlaylist.name}": ${error.message}`);
        }
      }
    } catch (error) {
      console.warn(
        `Portada no disponible para "${sourcePlaylist.name}": ${
          error instanceof Error ? error.message : error
        }`,
      );
    }
  }

  const { data: publicPlaylist, error: playlistError } = await db
    .from("public_playlists")
    .upsert(
      {
        source_playlist_id: sourcePlaylist.id,
        name: sourcePlaylist.name,
        image_url: imageUrl,
      },
      { onConflict: "source_playlist_id" },
    )
    .select("id")
    .single();
  if (playlistError) {
    throw new Error(`No se pudo copiar "${sourcePlaylist.name}": ${playlistError.message}`);
  }

  const sourceTracks = await getAllRows(
    "tracks",
    "id, spotify_track_id, name, artist, year, duration_ms, image_url",
    (query) => query.eq("playlist_id", sourcePlaylist.id),
  );
  const rows = sourceTracks.map((track) => ({
    public_playlist_id: publicPlaylist.id,
    source_track_id: track.id,
    spotify_track_id: track.spotify_track_id,
    name: track.name,
    artist: track.artist,
    year: track.year,
    duration_ms: track.duration_ms,
    image_url: track.image_url,
  }));

  for (let start = 0; start < rows.length; start += PAGE_SIZE) {
    const { error } = await db
      .from("public_tracks")
      .upsert(rows.slice(start, start + PAGE_SIZE), { onConflict: "source_track_id" });
    if (error) {
      throw new Error(`No se pudieron copiar canciones de "${sourcePlaylist.name}": ${error.message}`);
    }
  }

  const currentSourceTrackIds = new Set(sourceTracks.map((track) => track.id));
  const existingPublicTracks = await getAllRows(
    "public_tracks",
    "id, source_track_id",
    (query) => query.eq("public_playlist_id", publicPlaylist.id),
  );
  const staleIds = existingPublicTracks
    .filter((track) => !currentSourceTrackIds.has(track.source_track_id))
    .map((track) => track.id);

  for (let start = 0; start < staleIds.length; start += PAGE_SIZE) {
    const { error } = await db
      .from("public_tracks")
      .delete()
      .in("id", staleIds.slice(start, start + PAGE_SIZE));
    if (error) {
      throw new Error(`No se pudieron quitar canciones antiguas de "${sourcePlaylist.name}": ${error.message}`);
    }
  }

  console.log(
    `✓ ${sourcePlaylist.name}: ${sourceTracks.length} canciones${imageUrl ? " · portada guardada" : " · sin portada"}`,
  );
  return publicPlaylist.id;
}

async function main() {
  const sourcePlaylists = await getAllRows(
    "playlists",
    "id, name, spotify_playlist_id, image_url",
    (query) => query.eq("user_id", SOURCE_USER_ID),
  );
  const toPublish = sourcePlaylists.filter((playlist) => !isExcluded(playlist.name));
  const excluded = sourcePlaylists.filter((playlist) => isExcluded(playlist.name));

  console.log(`Playlists del perfil: ${sourcePlaylists.length}`);
  console.log(`${applyChanges ? "Se copiarán" : "Se copiarían"}: ${toPublish.length}`);
  for (const playlist of toPublish) console.log(`+ Para publicar: ${playlist.name}`);
  for (const playlist of excluded) console.log(`– Excluida: ${playlist.name}`);

  if (!applyChanges) {
    console.log("Vista previa: no se modificó ningún dato. Añade --apply para sincronizar.");
    return;
  }

  const publicPlaylistIds = [];
  for (const playlist of toPublish) {
    publicPlaylistIds.push(await syncPlaylist(playlist));
  }

  const existingPublicPlaylists = await getAllRows(
    "public_playlists",
    "id",
  );
  const keepIds = new Set(publicPlaylistIds);
  const stalePlaylistIds = existingPublicPlaylists
    .map((playlist) => playlist.id)
    .filter((id) => !keepIds.has(id));

  for (let start = 0; start < stalePlaylistIds.length; start += PAGE_SIZE) {
    const { error } = await db
      .from("public_playlists")
      .delete()
      .in("id", stalePlaylistIds.slice(start, start + PAGE_SIZE));
    if (error) throw new Error(`No se pudieron quitar playlists excluidas: ${error.message}`);
  }

  console.log(`Sincronización terminada. Catálogo público: ${publicPlaylistIds.length} playlists.`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
