"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";

type Playlist = { id: string; name: string; image: string | null };
export type ImportedPlaylist = { playlistId: string; name: string; trackCount: number; source?: "public" };

type PlaylistPickerProps = {
  busy: boolean;
  error: string | null;
  title: string;
  subtitle: string;
  returnTo: "/grupo" | "/grupo?modo=spotify" | "/solitario";
  continueLabel: string;
  onPick: (playlist: ImportedPlaylist) => Promise<void> | void;
  publicSuggestions?: boolean;
};

const SUGGESTED_PLAYLISTS: Playlist[] = [
  { id: "2WQxrq5bmHMlVuzvtwwywV", name: "Hitster Clásico", image: "https://image-cdn-ak.spotifycdn.com/image/ab67706c0000da841ac3445487e7b9fda661c3e2" },
  { id: "20kxyNTykQPlbmt15fiPqY", name: "Hitster Temazos", image: "https://image-cdn-ak.spotifycdn.com/image/ab67706c0000da84069ea19f454f917f04c53753" },
  { id: "0UY3oVANXRqflE5QjHhaH4", name: "Hitster - Summer Party Español", image: "https://image-cdn-fa.spotifycdn.com/image/ab67706c0000d72c346c177de2f906726abe6fd4" },
  { id: "1QY9CyIL36FDfzrwouPIPe", name: "Hitster - Latino", image: "https://image-cdn-ak.spotifycdn.com/image/ab67706c0000da84793555aa4a19ef1dc18bc05b" },
  { id: "2cT61hYCfIkwHAyVMwej9D", name: "Hitster - Rock en Español", image: "https://image-cdn-ak.spotifycdn.com/image/ab67706c0000da8442387689844ee6102856c9ee" },
  { id: "6VC9rrN0E9zseAZm9IrHic", name: "Hitster - Argentina", image: "https://image-cdn-ak.spotifycdn.com/image/ab67706c0000da84e8817722e6ab59e391946ddd" },
  { id: "1euXEmzcKZG6cnfapATEFD", name: "Hitster - Bingo - México", image: "https://image-cdn-ak.spotifycdn.com/image/ab67706c0000da84cb52d492d21cbba436f8a9e1" },
];

function formatRetryAfter(value: string | null): string | null {
  if (!value) return null;
  const parsedSeconds = Number(value);
  const seconds = Number.isFinite(parsedSeconds)
    ? Math.max(0, Math.ceil(parsedSeconds))
    : Math.max(0, Math.ceil((Date.parse(value) - Date.now()) / 1000));
  if (!Number.isFinite(seconds)) return null;
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (hours > 0) return `${hours} h ${minutes} min`;
  if (minutes > 0) return `${minutes} min`;
  return `${seconds} s`;
}

export function PlaylistPicker({
  busy,
  error,
  title,
  subtitle,
  returnTo,
  continueLabel,
  onPick,
  publicSuggestions = false,
}: PlaylistPickerProps) {
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [recentlyPlayed, setRecentlyPlayed] = useState<Playlist[]>([]);
  const [tab, setTab] = useState<"suggested" | "recent" | "personal">("suggested");
  const [personalLoading, setPersonalLoading] = useState(false);
  const [recentLoading, setRecentLoading] = useState(false);
  const [needsLogin, setNeedsLogin] = useState(false);
  const [spotifyLimited, setSpotifyLimited] = useState(false);
  const [spotifyRetryAfter, setSpotifyRetryAfter] = useState<string | null>(null);
  const [spotifyLimitReason, setSpotifyLimitReason] = useState<string | null>(null);
  const [personalLoaded, setPersonalLoaded] = useState(false);
  const [recentLoaded, setRecentLoaded] = useState(false);
  const personalLoadingRef = useRef(false);
  const recentLoadingRef = useRef(false);
  const [listError, setListError] = useState<string | null>(null);
  const [url, setUrl] = useState("");
  const [selectedPlaylist, setSelectedPlaylist] = useState<Playlist | null>(null);
  const [selectedUrl, setSelectedUrl] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [publicSuggested, setPublicSuggested] = useState<Playlist[]>([]);
  const [selectedIsPublic, setSelectedIsPublic] = useState(false);

  useEffect(() => {
    if (!publicSuggestions) return;
    let active = true;
    fetch("/api/guest-playlists", { cache: "no-store" })
      .then((response) => response.json())
      .then((data) => {
        if (active && Array.isArray(data.playlists)) setPublicSuggested(data.playlists);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [publicSuggestions]);

  async function loadPersonalPlaylists() {
    if (personalLoaded || needsLogin || personalLoadingRef.current) return;
    personalLoadingRef.current = true;
    setPersonalLoading(true);
    setListError(null);
    try {
      const res = await fetch("/api/playlists");
      if (res.status === 401) {
        setNeedsLogin(true);
        return;
      }
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "No se pudieron cargar tus playlists");
      setPlaylists(Array.isArray(data.playlists) ? data.playlists : []);
      setSpotifyLimited(Boolean(data.spotifyLimited));
      setSpotifyRetryAfter(data.retryAfter ?? null);
      setSpotifyLimitReason(data.spotifyLimitReason ?? null);
      setPersonalLoaded(true);
    } catch (e) {
      setListError((e as Error).message);
    } finally {
      personalLoadingRef.current = false;
      setPersonalLoading(false);
    }
  }

  async function loadRecentlyPlayed() {
    if (recentLoaded || needsLogin || recentLoadingRef.current) return;
    recentLoadingRef.current = true;
    setRecentLoading(true);
    setListError(null);
    try {
      const res = await fetch("/api/playlists/history");
      if (res.status === 401) {
        setNeedsLogin(true);
        return;
      }
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "No se pudo cargar el historial");
      setRecentlyPlayed(Array.isArray(data.playlists) ? data.playlists : []);
      setRecentLoaded(true);
    } catch (e) {
      setListError((e as Error).message);
    } finally {
      recentLoadingRef.current = false;
      setRecentLoading(false);
    }
  }

  function selectTab(nextTab: "suggested" | "recent" | "personal") {
    setTab(nextTab);
    if (nextTab === "personal") void loadPersonalPlaylists();
    if (nextTab === "recent") void loadRecentlyPlayed();
  }

  function choosePlaylist(playlist: Playlist) {
    setSelectedPlaylist(playlist);
    setSelectedIsPublic(publicSuggestions && tab === "suggested");
    setSelectedUrl(null);
    setImportError(null);
    setSyncMessage(null);
  }

  function chooseUrl() {
    const value = url.trim();
    if (!value) return;
    setSelectedPlaylist(null);
    setSelectedIsPublic(false);
    setSelectedUrl(value);
    setImportError(null);
    setSyncMessage(null);
  }

  async function requestImport(source: string, forceSync = false) {
    const res = await fetch("/api/playlists/import", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: source, ...(forceSync ? { forceSync: true } : {}) }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error ?? "No se pudo importar la playlist");
    return data as ImportedPlaylist;
  }

  async function syncSelectedPlaylist() {
    const source = selectedUrl ?? selectedPlaylist?.id;
    if (!source) return;

    setSyncing(true);
    setImportError(null);
    setSyncMessage(null);
    try {
      const data = await requestImport(source, true);
      setSyncMessage(`Sincronizada: ${data.trackCount} canciones guardadas localmente.`);
    } catch (e) {
      setImportError((e as Error).message);
    } finally {
      setSyncing(false);
    }
  }

  async function continueToGame() {
    if (selectedIsPublic && selectedPlaylist) {
      try {
        await onPick({ playlistId: selectedPlaylist.id, name: selectedPlaylist.name, trackCount: 0, source: "public" });
      } catch (e) {
        setImportError((e as Error).message);
      }
      return;
    }
    const source = selectedUrl ?? selectedPlaylist?.id;
    if (!source) return;

    setImporting(true);
    setImportError(null);
    try {
      const imported = await requestImport(source);
      await onPick(imported);
    } catch (e) {
      setImportError((e as Error).message);
    } finally {
      setImporting(false);
    }
  }

  const listLoading = tab === "recent" ? recentLoading : tab === "personal" && personalLoading;
  const listActionBusy = busy || importing || syncing || listLoading;
  const syncDisabled = listActionBusy || spotifyLimited;
  const selectedIsSaved =
    selectedPlaylist !== null && playlists.some((playlist) => playlist.id === selectedPlaylist.id);
  const continueDisabled = listActionBusy || (spotifyLimited && !selectedIsSaved && !selectedIsPublic);
  const message = importError ?? error ?? listError;
  const retryWait = formatRetryAfter(spotifyRetryAfter);
  const rawPlaylists =
    tab === "suggested"
      ? publicSuggestions
        ? publicSuggested
        : SUGGESTED_PLAYLISTS
      : tab === "recent"
        ? recentlyPlayed
        : playlists;
  const visiblePlaylists = Array.from(
    new Map(rawPlaylists.map((playlist) => [playlist.id, playlist])).values(),
  );

  return (
    <section className="flex flex-col gap-4 rounded-3xl border border-line bg-card p-5">
      <div>
        <p className="text-xs tracking-[0.2em] text-muted">{title}</p>
        <p className="mt-1 text-sm text-muted">{subtitle}</p>
      </div>

      <div className="grid grid-cols-3 gap-1 rounded-full border border-line bg-background p-1">
        {([
          ["suggested", "Sugeridas"],
          ["recent", "Volver a jugar"],
          ["personal", "Mis playlists"],
        ] as const).map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-pressed={tab === id}
            onClick={() => selectTab(id)}
            className={`rounded-full px-2 py-2 text-xs font-semibold transition sm:text-sm ${
              tab === id ? "bg-violet text-foreground" : "text-muted hover:text-foreground"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {needsLogin ? (
        <a
          href={`/api/auth/login?returnTo=${encodeURIComponent(returnTo)}`}
          className="rounded-full bg-lime py-4 text-center font-bold text-background transition hover:brightness-110"
        >
          Iniciar sesión con Spotify
        </a>
      ) : (
        <>
          {(listLoading || busy) && (
            <p className="py-2 text-center text-sm text-muted">
              {busy
                ? "Cargando playlist…"
                : tab === "recent"
                  ? "Cargando historial…"
                  : "Cargando tus playlists…"}
            </p>
          )}
          <div className="flex max-h-72 flex-col gap-2 overflow-y-auto">
            {visiblePlaylists.length === 0 ? (
              listLoading ? null : (
                <p className="py-6 text-center text-sm text-muted">
                  {tab === "recent"
                    ? "Las playlists aparecerán aquí después de empezar a jugar."
                    : tab === "personal"
                      ? "No hay playlists personales."
                      : "No hay playlists para mostrar."}
                </p>
              )
            ) : (
              visiblePlaylists.map((playlist) => (
                <div
                  key={playlist.id}
                  className={`flex items-center gap-2 rounded-2xl border bg-card-soft p-2 transition ${
                    selectedPlaylist?.id === playlist.id
                      ? "border-violet ring-2 ring-violet/40"
                      : "border-line hover:border-violet/60"
                  }`}
                >
                  <button
                    disabled={listActionBusy}
                    type="button"
                    aria-pressed={selectedPlaylist?.id === playlist.id}
                    onClick={() => choosePlaylist(playlist)}
                    className="flex min-w-0 flex-1 items-center gap-3 rounded-xl text-left disabled:opacity-40"
                  >
                    <span className="relative h-12 w-12 shrink-0 overflow-hidden rounded-xl bg-gradient-to-br from-[#3c2a7a] to-violet-soft">
                      {playlist.image && (
                        <Image src={playlist.image} alt="" fill sizes="48px" className="object-cover" />
                      )}
                    </span>
                    <span className="min-w-0 flex-1 truncate font-medium">{playlist.name}</span>
                  </button>
                  {selectedPlaylist?.id === playlist.id && !selectedIsPublic && (
                    <button
                      type="button"
                      disabled={syncDisabled}
                      onClick={syncSelectedPlaylist}
                      aria-label={`Sincronizar ${playlist.name} desde Spotify`}
                      className="shrink-0 rounded-full border border-violet/60 px-3 py-2 text-xs font-semibold text-foreground transition hover:bg-violet/20 disabled:opacity-40"
                    >
                      {syncing ? "…" : "Sincronizar"}
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </>
      )}

      <p className="text-sm text-muted">Elegir una lista no carga canciones; se cargarán al continuar.</p>
      <p className="text-sm text-muted">…o pega la URL de una playlist</p>
      <div className="flex gap-2">
        <input
          className="min-w-0 flex-1 rounded-xl border border-line bg-background px-3 py-2 text-foreground placeholder:text-muted/60"
          placeholder="https://open.spotify.com/playlist/…"
          value={url}
          disabled={syncDisabled}
          onChange={(event) => setUrl(event.target.value)}
        />
        <button
          type="button"
          disabled={syncDisabled || !url.trim()}
          onClick={chooseUrl}
          className="rounded-xl bg-violet px-5 font-semibold text-foreground disabled:opacity-40"
        >
          Seleccionar
        </button>
      </div>

      {(selectedPlaylist || selectedUrl) && (
        <div className="flex flex-col gap-2 border-t border-line pt-4">
          {selectedUrl && (
            <div className="flex items-center justify-between gap-3 rounded-2xl border border-violet/60 bg-card-soft p-3">
              <p className="min-w-0 truncate text-sm text-muted">Playlist pegada</p>
              <button
                type="button"
                disabled={syncDisabled}
                onClick={syncSelectedPlaylist}
                className="shrink-0 rounded-full border border-violet/60 px-3 py-2 text-xs font-semibold text-foreground transition hover:bg-violet/20 disabled:opacity-40"
              >
                {syncing ? "…" : "Sincronizar"}
              </button>
            </div>
          )}
          <button
            type="button"
            disabled={continueDisabled}
            onClick={() => void continueToGame()}
            className="rounded-full bg-lime py-4 font-bold text-background transition hover:brightness-110 disabled:opacity-40"
          >
            {importing || busy ? "Cargando canciones…" : continueLabel}
          </button>
          {syncMessage && <p className="text-center text-sm text-lime">{syncMessage}</p>}
        </div>
      )}

      {importing && <p className="text-center text-sm text-muted">Importando playlist…</p>}
      {spotifyLimited && (
        <p className="text-sm text-rose">
          {spotifyLimitReason === "QUOTA_EXCEEDED"
            ? `Spotify agotó la cuota de esta app. Las listas guardadas siguen visibles, pero no se pueden actualizar. ${
                retryWait ? `Espera aproximadamente ${retryWait} antes de volver a intentarlo.` : "Inténtalo más tarde."
              }`
            : "Spotify limita temporalmente las solicitudes. Se muestran las listas guardadas; vuelve a intentar más tarde para actualizarlas."}
        </p>
      )}
      {message && <p className="text-sm text-rose">{message}</p>}
    </section>
  );
}
