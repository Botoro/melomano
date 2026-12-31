"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { clipStartMs } from "@/lib/game";
import { CATEGORIES, LEVELS, ROUND_MS, type Difficulty } from "@/lib/group";
import { playStop, playTick, unlockSound } from "@/lib/sound";
import { useSpotifyPlayer } from "@/lib/spotify/use-player";
import { useSpotifyIframePlayer } from "@/lib/spotify/use-iframe-player";
import { CartillasPanel } from "@/components/cartillas-panel";
import { ComoSeJuegaModal } from "@/components/como-se-juega";
import { PlaylistPicker } from "@/components/playlist-picker";

type Track = {
  id: string;
  name: string;
  artist: string;
  year: number;
  spotifyTrackId: string;
  durationMs: number;
  imageUrl: string | null;
};
type Phase = "idle" | "preparing" | "spinning" | "playing" | "revealed";
type AccessMode = "choose" | "spotify" | "guest";
type PublicPlaylist = { id: string; name: string; image: string | null };

const SPOTIFY_GROUP_LOGIN = "/api/auth/login?returnTo=%2Fgrupo%3Fmodo%3Dspotify";

const DISC_BG =
  "conic-gradient(from 0deg, transparent 0deg, rgba(255,255,255,0.14) 35deg, transparent 80deg, transparent 180deg, rgba(255,255,255,0.08) 215deg, transparent 260deg), repeating-radial-gradient(circle at center, #15151f 0 2px, #0b0b12 3px 4px)";

const WAVE = Array.from({ length: 44 }, (_, i) => 18 + Math.round(Math.abs(Math.sin(i * 0.63)) * 70));
const RING_LENGTH = 2 * Math.PI * 20;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function guestClipStartSeconds(track: Track): number {
  const span = Math.min(10_000, Math.max(0, track.durationMs - 20_000));
  let hash = 0;
  for (const char of track.id) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return Math.floor((span ? hash % span : 0) / 1000);
}

function formatTrackDuration(durationMs: number): string {
  const totalSeconds = Math.floor(durationMs / 1000);
  return `${Math.floor(totalSeconds / 60)}:${String(totalSeconds % 60).padStart(2, "0")}`;
}

export default function GrupoPage() {
  return (
    <Suspense fallback={<main className="mx-auto w-full max-w-md px-4 py-10 text-center text-sm text-muted">Cargando Grupo…</main>}>
      <GrupoGame />
    </Suspense>
  );
}

function GrupoGame() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const requestedMode = searchParams.get("modo");
  const loginError = searchParams.get("error");
  const [accessMode, setAccessMode] = useState<AccessMode>(
    requestedMode === "invitado" ? "guest" : requestedMode === "spotify" ? "spotify" : "choose",
  );
  const [spotifySession, setSpotifySession] = useState<boolean | null>(null);
  const [playlist, setPlaylist] = useState<{ id: string; name: string } | null>(null);
  const {
    status: playerStatus,
    playerError,
    ensureDevice,
    reconnect,
    preparePlayback,
    play,
    pause,
    resume,
  } = useSpotifyPlayer(accessMode === "spotify" && playlist !== null);
  const [reconnecting, setReconnecting] = useState(false);
  const [cartillasOpen, setCartillasOpen] = useState(false);
  const [ajustesOpen, setAjustesOpen] = useState(false);
  const [comoJugarOpen, setComoJugarOpen] = useState(false);
  const [tracks, setTracks] = useState<Track[]>([]);
  const spotifyEmbed = useSpotifyIframePlayer(
    accessMode === "guest" && playlist !== null,
    tracks[0]?.spotifyTrackId ?? null,
    playlist?.id ?? null,
  );
  const pauseEmbed = spotifyEmbed.pause;
  const [loadingTracks, setLoadingTracks] = useState(false);
  const [publicPlaylists, setPublicPlaylists] = useState<PublicPlaylist[]>([]);
  const [loadingPublicPlaylists, setLoadingPublicPlaylists] = useState(true);
  const [selectedPublicPlaylistId, setSelectedPublicPlaylistId] = useState("");
  const [publicPlaylistError, setPublicPlaylistError] = useState<string | null>(null);
  const [difficulty, setDifficulty] = useState<Difficulty>("facil");
  const [phase, setPhase] = useState<Phase>("idle");
  const [active, setActive] = useState<number | null>(null);
  const [category, setCategory] = useState<number | null>(null);
  const [song, setSong] = useState<Track | null>(null);
  const [timeLeft, setTimeLeft] = useState(ROUND_MS);
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [answerOpen, setAnswerOpen] = useState(false);
  const [showGuestSpoilerWarning, setShowGuestSpoilerWarning] = useState(false);
  const playedRef = useRef<Set<string>>(new Set());
  const roundStartingRef = useRef(false);
  const historyRecordedRef = useRef(false);
  const nowPlayingRef = useRef<HTMLElement | null>(null);

  const running =
    phase === "playing" &&
    !paused &&
    timeLeft > 0 &&
    (accessMode !== "guest" || spotifyEmbed.isPlaying);

  useEffect(() => {
    let active = true;
    fetch("/api/me", { cache: "no-store" })
      .then((response) => {
        if (active) setSpotifySession(response.ok);
      })
      .catch(() => {
        if (active) setSpotifySession(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (accessMode !== "guest" || playlist !== null) return;
    let active = true;
    fetch("/api/guest-playlists", { cache: "no-store" })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error ?? "No se pudieron cargar las playlists públicas.");
        if (!active) return;
        const playlists = Array.isArray(data.playlists) ? data.playlists : [];
        setPublicPlaylists(playlists);
        setSelectedPublicPlaylistId((selected) =>
          playlists.some((item: PublicPlaylist) => item.id === selected) ? selected : playlists[0]?.id ?? "",
        );
      })
      .catch((cause) => {
        if (active) setPublicPlaylistError((cause as Error).message);
      })
      .finally(() => {
        if (active) setLoadingPublicPlaylists(false);
      });
    return () => {
      active = false;
    };
  }, [accessMode, playlist]);

  useEffect(() => {
    if (!running) return;
    const interval = setInterval(() => setTimeLeft((t) => Math.max(0, t - 100)), 100);
    return () => clearInterval(interval);
  }, [running]);

  useEffect(() => {
    if (accessMode !== "guest" || !playlist || !nowPlayingRef.current) return;

    const observer = new IntersectionObserver(([entry]) => {
      setShowGuestSpoilerWarning(entry.boundingClientRect.bottom < 0);
    });
    observer.observe(nowPlayingRef.current);
    return () => observer.disconnect();
  }, [accessMode, playlist]);

  useEffect(() => {
    if (phase !== "playing" || timeLeft !== 0) return;
    if (accessMode === "guest") pauseEmbed();
    else void pause();
  }, [phase, timeLeft, accessMode, pause, pauseEmbed]);

  async function openPlaylist(id: string, mode: "spotify" | "guest" = "spotify") {
    setError(null);
    setLoadingTracks(true);
    try {
      const endpoint = mode === "guest" ? "/api/guest-playlists" : "/api/playlists";
      const res = await fetch(`${endpoint}/${encodeURIComponent(id)}/tracks`);
      if (res.status === 401) {
        setAccessMode("choose");
        return;
      }
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "No se pudo cargar la playlist");
      if (data.tracks.length === 0) throw new Error("La playlist no tiene canciones");
      playedRef.current = new Set();
      historyRecordedRef.current = false;
      setTracks(data.tracks);
      setPlaylist({ id, name: data.name });
      resetRound();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoadingTracks(false);
    }
  }

  async function openSelectedPublicPlaylist() {
    if (!selectedPublicPlaylistId) return;
    await openPlaylist(selectedPublicPlaylistId, "guest");
  }

  function chooseGuestMode() {
    setPublicPlaylistError(null);
    setLoadingPublicPlaylists(true);
    setAccessMode("guest");
  }

  function resetRound() {
    setPhase("idle");
    setActive(null);
    setCategory(null);
    setSong(null);
    setTimeLeft(ROUND_MS);
    setPaused(false);
  }

  async function spin() {
    if (tracks.length === 0 || roundStartingRef.current) return;
    const playbackReady = accessMode === "guest" ? spotifyEmbed.ready : playerStatus === "ready";
    if (!playbackReady) {
      setError(
        accessMode === "guest"
          ? "El Spotify Embed todavía se está preparando."
          : "Conecta el reproductor de Spotify antes de empezar otra ronda.",
      );
      return;
    }

    roundStartingRef.current = true;
    setAnswerOpen(false);
    setError(null);
    unlockSound();
    setPhase("preparing");
    setCategory(null);
    setSong(null);
    setPaused(false);

    try {
      if (accessMode === "spotify") await preparePlayback();

      let pool = tracks.filter((t) => !playedRef.current.has(t.id));
      if (pool.length === 0) {
        playedRef.current.clear();
        pool = tracks;
      }
      const picked = pool[Math.floor(Math.random() * pool.length)];
      playedRef.current.add(picked.id);
      setSong(picked);
      setTimeLeft(ROUND_MS);

      setPhase("spinning");

      const n = CATEGORIES.length;
      const target = Math.floor(Math.random() * n);
      const steps = 20 + ((((target - 19) % n) + n) % n);
      for (let i = 0; i < steps; i++) {
        setActive(i % n);
        if (!muted) playTick();
        await sleep(70 + Math.round((i / steps) ** 3 * 260));
      }
      setCategory(target);
      if (!muted) playStop();

      if (accessMode === "guest") {
        spotifyEmbed.play(picked.spotifyTrackId, guestClipStartSeconds(picked));
      } else {
        await play(picked.spotifyTrackId, clipStartMs(picked.id, picked.durationMs));
      }
      setPhase("playing");
      if (accessMode === "spotify" && !historyRecordedRef.current && playlist?.id) {
        historyRecordedRef.current = true;
        void fetch("/api/playlists/history", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ playlistId: playlist.id }),
        })
          .then((response) => {
            if (!response.ok) historyRecordedRef.current = false;
          })
          .catch(() => {
            historyRecordedRef.current = false;
          });
      }
    } catch (e) {
      setError((e as Error).message);
      setPhase("idle");
      setCategory(null);
      setSong(null);
    } finally {
      roundStartingRef.current = false;
    }
  }

  async function reveal() {
    setPhase("revealed");
    setAnswerOpen(true);
    setPaused(false);
    setError(null);
    try {
      if (accessMode === "guest") spotifyEmbed.pause();
      else await pause();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function reconectar() {
    setError(null);
    setReconnecting(true);
    try {
      await reconnect();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setReconnecting(false);
    }
  }

  async function togglePause() {
    setError(null);
    try {
      const shouldResume = paused || (accessMode === "guest" && !spotifyEmbed.isPlaying);
      if (shouldResume) {
        if (accessMode === "guest") spotifyEmbed.resume();
        else await resume();
        setPaused(false);
      } else {
        if (accessMode === "guest") spotifyEmbed.pause();
        else await pause();
        setPaused(true);
      }
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function replay() {
    if (!song) return;
    setError(null);
    try {
      if (accessMode === "guest") {
        spotifyEmbed.play(song.spotifyTrackId, guestClipStartSeconds(song));
      } else {
        await ensureDevice();
        await play(song.spotifyTrackId, clipStartMs(song.id, song.durationMs));
      }
      if (phase === "playing") {
        setTimeLeft(ROUND_MS);
        setPaused(false);
      }
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function goHome() {
    if (accessMode === "guest") {
      pauseEmbed();
    } else {
      await pause().catch(() => undefined);
    }
    router.push("/");
  }

  function changePlaylist() {
    setPlaylist(null);
    setTracks([]);
    setAnswerOpen(false);
    resetRound();
  }

  function changeAccessMode() {
    changePlaylist();
    setAccessMode("choose");
    router.replace("/grupo");
  }

  function mainAction() {
    if (phase === "idle" || phase === "revealed") {
      const playbackReady = accessMode === "guest" ? spotifyEmbed.ready : playerStatus === "ready";
      if (!playbackReady) {
        setError(accessMode === "guest" ? "Espera a que el Spotify Embed esté listo." : "Conecta Spotify para continuar.");
        return;
      }
      return void spin();
    }
    if (phase === "playing") return void reveal();
  }

  if (!playlist) {
    const showAccessChoice = accessMode === "choose" || (accessMode === "spotify" && spotifySession !== true);
    return (
      <main className="mx-auto flex w-full max-w-md flex-col gap-6 px-4 pb-16 pt-6">
        <header className="flex items-center justify-between">
          <Link
            href="/"
            className="inline-flex items-center gap-2 rounded-full border border-line bg-card px-4 py-2 text-sm font-medium text-foreground transition hover:border-violet/60"
          >
            Inicio
          </Link>
          <span className="text-xs tracking-[0.2em] text-muted">MELOMANIA GRUPO</span>
        </header>

        {showAccessChoice ? (
          <section className="flex flex-col gap-4 rounded-3xl border border-line bg-card p-5">
            <div>
              <p className="text-xs tracking-[0.2em] text-muted">JUGAR EN GRUPO</p>
              <h1 className="mt-2 text-2xl font-black">¿Cómo quieren empezar?</h1>
              <p className="mt-2 text-sm text-muted">
                Elige una forma de entrar. La partida y sus reglas son las mismas para todos.
              </p>
            </div>
            {loginError && (
              <p role="alert" className="text-sm text-rose">
                {loginError === "scopes"
                  ? "Spotify no concedió los permisos necesarios. Intenta iniciar sesión de nuevo."
                  : "No se pudo iniciar sesión con Spotify. Inténtalo otra vez."}
              </p>
            )}
            {spotifySession === true ? (
              <button
                type="button"
                onClick={() => setAccessMode("spotify")}
                className="w-full rounded-full bg-lime py-4 font-bold text-background transition hover:brightness-110"
              >
                Iniciar con Spotify
              </button>
            ) : spotifySession === false ? (
              <a
                href={SPOTIFY_GROUP_LOGIN}
                className="w-full rounded-full bg-lime py-4 text-center font-bold text-background transition hover:brightness-110"
              >
                Iniciar con Spotify
              </a>
            ) : (
              <button
                type="button"
                disabled
                className="w-full rounded-full bg-lime py-4 font-bold text-background opacity-50"
              >
                Verificando sesión…
              </button>
            )}
            <button
              type="button"
              onClick={chooseGuestMode}
              className="w-full rounded-full border border-violet/60 bg-card-soft py-4 font-bold text-foreground transition hover:bg-violet/20"
            >
              Iniciar como invitado
            </button>
            <p className="text-center text-xs text-muted">
              Invitado: elige una playlist del catálogo público. No necesitas conectar una cuenta a MeloMania.
            </p>
          </section>
        ) : accessMode === "guest" ? (
          <section className="flex flex-col gap-4 rounded-3xl border border-line bg-card p-5">
            <div>
              <p className="text-xs tracking-[0.2em] text-muted">MODO INVITADO · GRUPO</p>
              <h1 className="mt-2 text-2xl font-black">Elige una playlist</h1>
              <p className="mt-2 text-sm text-muted">
                Estas listas se copiaron al catálogo público para jugar sin conectar MeloMania a Spotify.
              </p>
            </div>
            {loadingPublicPlaylists ? (
              <p className="py-4 text-center text-sm text-muted">Cargando playlists…</p>
            ) : publicPlaylists.length > 0 ? (
              <>
                <div className="flex max-h-72 flex-col gap-2 overflow-y-auto" aria-label="Playlists públicas">
                  {publicPlaylists.map((item) => {
                    const selected = selectedPublicPlaylistId === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        aria-pressed={selected}
                        disabled={loadingTracks}
                        onClick={() => setSelectedPublicPlaylistId(item.id)}
                        className={`flex items-center gap-3 rounded-2xl border bg-card-soft p-2 text-left transition disabled:opacity-40 ${
                          selected ? "border-violet ring-2 ring-violet/40" : "border-line hover:border-violet/60"
                        }`}
                      >
                    <span className="relative flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-gradient-to-br from-[#3c2a7a] to-violet-soft text-xl">
                      {item.image ? (
                        <Image src={item.image} alt="" fill sizes="48px" className="object-cover" />
                      ) : (
                        "♪"
                      )}
                    </span>
                        <span className="min-w-0 flex-1 truncate font-medium">{item.name}</span>
                        <span
                          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-bold ${
                            selected ? "bg-violet text-foreground" : "text-muted"
                          }`}
                          aria-hidden
                        >
                          {selected ? "✓" : ""}
                        </span>
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  onClick={() => void openSelectedPublicPlaylist()}
                  disabled={!selectedPublicPlaylistId || loadingTracks}
                  className="w-full rounded-full bg-lime py-4 font-bold text-background transition hover:brightness-110 disabled:opacity-40"
                >
                  {loadingTracks ? "Cargando canciones…" : "Continuar al juego"}
                </button>
              </>
            ) : (
              <p className="rounded-2xl border border-line bg-background p-4 text-center text-sm text-muted">
                Todavía no hay playlists disponibles en el catálogo público.
              </p>
            )}
            {(publicPlaylistError || error) && (
              <p role="alert" className="text-sm text-rose">{publicPlaylistError ?? error}</p>
            )}
            <p className="text-xs text-muted">
              El Embed de Spotify queda visible durante la partida. Spotify puede limitar previews o bloquear el inicio automático.
            </p>
            <button
              type="button"
              onClick={() => setAccessMode("choose")}
              className="self-center text-sm text-muted underline underline-offset-4"
            >
              Cambiar forma de jugar
            </button>
          </section>
        ) : (
          <div className="flex flex-col gap-4">
            <PlaylistPicker
              title="JUGAR EN GRUPO · SPOTIFY"
              subtitle="Elige la playlist de la ronda"
              returnTo="/grupo?modo=spotify"
              continueLabel="Continuar al juego"
              busy={loadingTracks}
              error={error}
              publicSuggestions
              onPick={({ playlistId, source }) => openPlaylist(playlistId, source === "public" ? "guest" : "spotify")}
            />
            <button
              type="button"
              onClick={() => setAccessMode("choose")}
              className="self-center text-sm text-muted underline underline-offset-4"
            >
              Cambiar forma de jugar
            </button>
          </div>
        )}
      </main>
    );
  }

  const locked = phase === "preparing" || phase === "spinning" || phase === "playing";
  const chosen = category !== null ? CATEGORIES[category] : null;
  const chosenTitle = chosen?.titleByDifficulty?.[difficulty] ?? chosen?.title;
  const chosenSub = chosen?.sub?.[difficulty];
  const isDurationCategory = chosenTitle === "Duración";
  const formattedDuration = song
    ? song.durationMs > 0
      ? formatTrackDuration(song.durationMs)
      : "No disponible"
    : null;
  const timeUp = phase === "playing" && timeLeft === 0;
  const spinningDisc = running;
  const playbackReady = accessMode === "guest" ? spotifyEmbed.ready : playerStatus === "ready";
  const playerStatusLabel = accessMode === "guest"
    ? spotifyEmbed.error
      ? "Embed con error"
      : !spotifyEmbed.ready
        ? "Preparando Spotify Embed…"
        : spotifyEmbed.isPlaying
          ? "Spotify Embed reproduciendo"
          : "Spotify Embed listo"
    : {
        loading: "Preparando reproductor…",
        disconnected: "Reproductor listo para conectar",
        connecting: "Conectando Spotify…",
        ready: "Reproductor conectado",
        error: "Reproductor desconectado",
      }[playerStatus];
  const needsSpotifyReauthorization = [error, playerError].some((message) =>
    message?.toLowerCase().includes("invalid token scopes"),
  );
  const mainLabel =
    phase === "preparing"
      ? accessMode === "guest" ? "Preparando Embed…" : "Conectando Spotify…"
      : phase === "spinning"
        ? "Girando…"
        : phase === "playing"
          ? "Revelar respuesta"
          : !playbackReady
            ? accessMode === "guest" ? "Preparando Spotify Embed…" : "Conecta Spotify para continuar"
            : "Girar categorías";

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 pb-16 pt-4 lg:px-10 lg:pt-6">
      <header className="flex items-center justify-between">
        <Link
          href="/"
          onClick={(event) => {
            event.preventDefault();
            void goHome();
          }}
          aria-label="Inicio"
          className="inline-flex h-9 items-center justify-center gap-2 rounded-full border border-line bg-card px-3 text-sm font-medium text-foreground transition hover:border-violet/60 sm:h-auto sm:px-4 sm:py-2"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M3 10.5 12 3l9 7.5V21a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z" />
          </svg>
          <span className="hidden sm:inline">Inicio</span>
        </Link>
        <div className="flex items-center gap-3">
          <span className="hidden text-xs tracking-[0.2em] text-muted sm:inline">MELOMANIA GRUPO</span>
          <button
            type="button"
            onClick={() => setCartillasOpen(true)}
            className="rounded-full border border-violet/60 px-3 py-1.5 text-xs font-semibold text-foreground transition hover:bg-violet/20"
          >
            Cartones
          </button>
          <button
            type="button"
            onClick={() => setComoJugarOpen(true)}
            aria-label="Cómo se juega"
            className="flex h-9 w-9 items-center justify-center rounded-full border border-line text-sm font-bold text-muted transition hover:text-foreground"
          >
            ?
          </button>
          <button
            type="button"
            onClick={() => setAjustesOpen(true)}
            aria-label="Ajustes de partida"
            className="flex h-9 w-9 items-center justify-center rounded-full border border-line text-muted transition hover:text-foreground sm:hidden"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <circle cx="12" cy="12" r="3" />
              <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
            </svg>
          </button>
          <button
            type="button"
            onClick={() => {
              if (muted) unlockSound();
              setMuted((m) => !m);
            }}
            aria-label={muted ? "Activar sonido" : "Silenciar sonido"}
            className="flex h-9 w-9 items-center justify-center rounded-full border border-line text-muted transition hover:text-foreground"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
              <path d="M11 5L6 9H2v6h4l5 4V5z" />
              {muted ? (
                <path d="M23 9l-6 6M17 9l6 6" />
              ) : (
                <path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14" />
              )}
            </svg>
          </button>
        </div>
      </header>

      {accessMode === "guest" && showGuestSpoilerWarning && (
        <aside
          role="status"
          className="fixed inset-x-4 top-4 z-50 mx-auto flex max-w-xl items-center gap-3 rounded-2xl border border-amber-400/50 bg-[#241d0c]/95 p-4 text-sm text-amber-100 shadow-xl backdrop-blur"
        >
          <span aria-hidden="true" className="text-xl">⚠️</span>
          <p>
            <strong>¡Ojo con el spoiler!</strong> Más abajo está el reproductor de Spotify.
            Si sigues bajando, podrías ver la canción que está sonando.
          </p>
        </aside>
      )}

      <section className="hidden items-center justify-between gap-4 rounded-2xl border border-line bg-card p-4 sm:flex">
        <div className="min-w-0">
          <p className="text-xs tracking-[0.2em] text-muted">
            {accessMode === "guest" ? "PLAYLIST PÚBLICA · INVITADO" : "PLAYLIST ACTIVA · SPOTIFY"}
          </p>
          <p className="truncate text-lg font-bold">{playlist.name}</p>
          <p className="text-xs text-muted" aria-live="polite">{playerStatusLabel}</p>
        </div>
        <div className="flex shrink-0 flex-wrap justify-end gap-2">
          {accessMode === "spotify" && playerStatus !== "ready" && (
            <button
              type="button"
              onClick={reconectar}
              disabled={locked || reconnecting || playerStatus === "loading" || playerStatus === "connecting"}
              className="rounded-full border border-violet/60 px-4 py-2 text-sm text-foreground transition hover:bg-violet/20 disabled:opacity-40"
            >
              {reconnecting || playerStatus === "loading" || playerStatus === "connecting"
                ? "Conectando…"
                : "Reintentar conexión"}
            </button>
          )}
          <button
            type="button"
            onClick={changePlaylist}
            disabled={locked}
            className="rounded-full border border-line px-4 py-2 text-sm text-muted transition hover:text-foreground disabled:opacity-40"
          >
            Cambiar playlist
          </button>
          <button
            type="button"
            onClick={changeAccessMode}
            disabled={locked}
            className="rounded-full border border-line px-4 py-2 text-sm text-muted transition hover:text-foreground disabled:opacity-40"
          >
            Cambiar modo
          </button>
        </div>
      </section>

      <div className="grid grid-cols-2 gap-2 rounded-full border border-line bg-card p-1">
        {LEVELS.map((level) => (
          <button
            key={level.id}
            type="button"
            onClick={() => setDifficulty(level.id)}
            disabled={locked}
            className={`rounded-full py-2 text-sm font-semibold transition disabled:opacity-40 ${
              difficulty === level.id ? "bg-violet text-foreground" : "text-muted"
            }`}
          >
            {level.label} · {level.face}
          </button>
        ))}
      </div>

      <section className="grid grid-cols-2 gap-2 sm:grid-cols-5 sm:gap-3">
        {CATEGORIES.map((c, i) => {
          const isActive = active === i;
          const title = c.titleByDifficulty?.[difficulty] ?? c.title;
          const sub = c.sub?.[difficulty];
          return (
            <div
              key={i}
              className={`flex min-h-20 flex-col items-center justify-center rounded-2xl p-2 text-center transition duration-200 sm:min-h-32 ${
                i === CATEGORIES.length - 1 ? "col-span-2 sm:col-span-1" : ""
              }`}
              style={{
                background: c.color,
                color: c.ink,
                opacity: active === null || isActive ? 1 : 0.35,
                transform: isActive ? "scale(1.05)" : "scale(1)",
                boxShadow: isActive ? `0 0 40px -6px ${c.color}` : undefined,
              }}
            >
              <span className="text-sm font-bold leading-tight sm:text-base">{title}</span>
              {sub && <span className="mt-1 text-xs font-semibold opacity-80 sm:text-sm">{sub}</span>}
            </div>
          );
        })}
      </section>

      <div className="sticky bottom-4 z-30 sm:static">
        <button
          type="button"
          onClick={mainAction}
          disabled={
            phase === "preparing" ||
            phase === "spinning" ||
            tracks.length === 0 ||
            ((phase === "idle" || phase === "revealed") && !playbackReady)
          }
          className="w-full rounded-full bg-lime py-5 text-xl font-bold text-background shadow-[0_10px_30px_-8px_rgba(0,0,0,0.9)] transition hover:brightness-110 disabled:opacity-40 sm:shadow-none"
        >
          {mainLabel}
        </button>
      </div>

      <section
        ref={nowPlayingRef}
        className="flex flex-col gap-6 rounded-3xl border border-violet/60 bg-card p-4 shadow-[0_0_60px_-20px_rgba(124,92,255,0.7)] sm:p-6 lg:p-8"
      >
        <div className="flex items-center justify-between">
          <p className="text-xs tracking-[0.2em] text-muted">AHORA SUENA</p>
          <p className="text-sm text-muted">
            {phase === "idle" && "Gira para empezar"}
            {phase === "preparing" && (accessMode === "guest" ? "Preparando Spotify Embed…" : "Conectando el reproductor…")}
            {phase === "spinning" && "Girando…"}
            {phase === "playing" && (
              timeUp
                ? "¡Tiempo!"
                : paused
                  ? "En pausa"
                  : accessMode === "guest" && !spotifyEmbed.isPlaying
                    ? "Toca Play en el Spotify Embed"
                    : "Escuchad y debatid"
            )}
            {phase === "revealed" && "Respuesta"}
          </p>
        </div>

        <div className="relative">
        <div className="hidden items-center gap-6 sm:flex sm:flex-row">
          <div className="relative aspect-square w-40 shrink-0 sm:w-48">
            <div className="absolute inset-0 rounded-full border border-violet/20" />
            <div
              className={`absolute inset-3 rounded-full ${spinningDisc ? "animate-spin" : ""}`}
              style={{ animationDuration: "5s", animationTimingFunction: "linear", background: DISC_BG }}
            />
            <div className="absolute left-1/2 top-1/2 flex h-[40%] w-[40%] -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-violet text-2xl">
              ♪
            </div>
          </div>

          <div className="flex w-full min-w-0 flex-1 flex-col gap-4">
            <div className="relative flex w-full flex-col items-center gap-4 sm:absolute sm:left-1/2 sm:top-0 sm:h-28 sm:w-24 sm:-translate-x-1/2 sm:justify-center">
              <div className="relative h-24 w-24">
                <svg viewBox="0 0 48 48" className="h-full w-full -rotate-90" aria-hidden>
                  <circle cx="24" cy="24" r="20" fill="none" stroke="#272737" strokeWidth="4" />
                  <circle
                    cx="24"
                    cy="24"
                    r="20"
                    fill="none"
                    stroke="#c6f753"
                    strokeWidth="4"
                    strokeLinecap="round"
                    strokeDasharray={RING_LENGTH}
                    strokeDashoffset={RING_LENGTH * (1 - timeLeft / ROUND_MS)}
                  />
                </svg>
                <span className="absolute inset-0 flex items-center justify-center text-2xl font-black">
                  {Math.ceil(timeLeft / 1000)}
                </span>
              </div>
            </div>
            {song && (phase === "playing" || phase === "revealed") && (
              <div className="flex w-full gap-3 sm:absolute sm:right-0 sm:top-0 sm:w-52 sm:flex-col">
                {!timeUp && (
                  <button
                    type="button"
                    onClick={togglePause}
                    className="w-full flex-1 rounded-full border border-violet/60 py-3 font-semibold text-foreground transition hover:bg-violet/20"
                  >
                    {paused || (accessMode === "guest" && !spotifyEmbed.isPlaying)
                      ? "▶ Reanudar"
                      : "⏸ Pausar"}
                  </button>
                )}
                <button
                  type="button"
                  onClick={replay}
                  className="w-full flex-1 rounded-full border border-line py-3 font-semibold text-muted transition hover:text-foreground"
                >
                  ↺ Reproducir de nuevo
                </button>
              </div>
            )}
            <div className="hidden h-28 sm:block" aria-hidden />
            <div className="flex h-12 w-full items-center justify-between gap-[3px]">
              {WAVE.map((h, i) => (
                <span
                  key={i}
                  className="w-[3px] rounded-full bg-violet transition-[height] duration-200"
                  style={{
                    height: `${
                      spinningDisc ? Math.round(h * (0.35 + 0.65 * Math.abs(Math.sin(timeLeft / 120 + i)))) : h
                    }%`,
                    opacity: phase === "playing" ? 1 : 0.45,
                  }}
                />
              ))}
            </div>
          </div>
        </div>

        </div>

        <div className="flex flex-col gap-5 sm:hidden">
          <div className="flex items-center gap-4">
            <div className="relative h-14 w-14 shrink-0">
              <svg viewBox="0 0 48 48" className="h-full w-full -rotate-90" aria-hidden>
                <circle cx="24" cy="24" r="20" fill="none" stroke="#272737" strokeWidth="4" />
                <circle
                  cx="24"
                  cy="24"
                  r="20"
                  fill="none"
                  stroke="#c6f753"
                  strokeWidth="4"
                  strokeLinecap="round"
                  strokeDasharray={RING_LENGTH}
                  strokeDashoffset={RING_LENGTH * (1 - timeLeft / ROUND_MS)}
                />
              </svg>
              <span className="absolute inset-0 flex items-center justify-center text-base font-black">
                {Math.ceil(timeLeft / 1000)}
              </span>
            </div>
            <div className="flex h-12 min-w-0 flex-1 items-center justify-between gap-[3px]">
              {WAVE.map((h, i) => (
                <span
                  key={i}
                  className="w-[3px] rounded-full bg-violet transition-[height] duration-200"
                  style={{
                    height: `${
                      spinningDisc ? Math.round(h * (0.35 + 0.65 * Math.abs(Math.sin(timeLeft / 120 + i)))) : h
                    }%`,
                    opacity: phase === "playing" ? 1 : 0.45,
                  }}
                />
              ))}
            </div>
          </div>
          <div className="flex items-center justify-center gap-6">
            <button
              type="button"
              onClick={replay}
              disabled={!song}
              aria-label="Reproducir de nuevo"
              className="flex h-14 w-14 items-center justify-center rounded-full border border-line bg-card-soft text-muted transition hover:text-foreground disabled:opacity-40"
            >
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
                <path d="M3 3v5h5" />
              </svg>
            </button>
            <button
              type="button"
              onClick={togglePause}
              disabled={!song || timeUp}
              aria-label={paused || (accessMode === "guest" && !spotifyEmbed.isPlaying) ? "Reanudar" : "Pausar"}
              className="flex h-20 w-20 items-center justify-center rounded-full bg-violet text-foreground shadow-[0_0_30px_-6px_rgba(124,92,255,0.9)] transition hover:brightness-110 disabled:opacity-40"
            >
              {paused || (accessMode === "guest" && !spotifyEmbed.isPlaying) ? (
                <svg width="26" height="26" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                  <path d="M7 4.5v15l12-7.5z" />
                </svg>
              ) : (
                <svg width="26" height="26" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                  <path d="M6 4.5h4v15H6zM14 4.5h4v15h-4z" />
                </svg>
              )}
            </button>
          </div>
        </div>

        {(error || playerError || (accessMode === "guest" && spotifyEmbed.error)) && (
          <p className="text-center text-sm text-rose">{error ?? playerError ?? spotifyEmbed.error}</p>
        )}
        {needsSpotifyReauthorization && (
          <a
            href="/api/auth/reauthorize"
            className="mx-auto text-center text-sm font-semibold text-violet-soft underline underline-offset-4"
          >
            Actualizar permisos de Spotify
          </a>
        )}
      </section>
      {accessMode === "guest" && (
        <section className="mt-[2000px] flex flex-col gap-3 rounded-2xl border border-line bg-card p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs tracking-[0.2em] text-muted">SPOTIFY EMBED · VISIBLE</p>
            <p className="text-xs text-muted" aria-live="polite">
              {spotifyEmbed.isPlaying ? "Reproduciendo" : spotifyEmbed.ready ? "Listo / en pausa" : "Cargando…"}
            </p>
          </div>
          <div
            ref={spotifyEmbed.containerRef}
            className="min-h-[152px] overflow-hidden rounded-xl bg-background"
          />
          <p className="text-xs text-muted">
            Si el audio no comienza automáticamente, inicia la reproducción con Play en el Embed.
            {spotifyEmbed.error ? ` ${spotifyEmbed.error}` : ""}
          </p>
        </section>
      )}
      {answerOpen && phase === "revealed" && song && chosen && (
        <div className="fixed inset-0 z-[60] flex min-h-dvh items-center justify-center overflow-y-auto bg-background/95 px-4 py-8 backdrop-blur">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="group-answer-title"
            className="flex w-full max-w-3xl flex-col items-center gap-6 rounded-3xl border-[5px] bg-card p-6 text-center sm:p-10"
            style={{
              borderColor: chosen.color,
              boxShadow: `0 0 80px -18px ${chosen.color}99`,
            }}
          >
            <div className="flex w-full items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold tracking-[0.3em] text-lime">¡RESPUESTA!</p>
                <h2 id="group-answer-title" className="mt-3 text-2xl font-black sm:text-4xl">
                  {chosenTitle}
                  {chosenSub && (
                    <span className="ml-2 text-base font-semibold text-muted sm:text-xl">{chosenSub}</span>
                  )}
                </h2>
              </div>
              <button
                type="button"
                aria-label="Cerrar respuesta"
                onClick={() => setAnswerOpen(false)}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-line text-xl leading-none text-muted transition hover:border-violet/60 hover:text-foreground"
              >
                ×
              </button>
            </div>

            {isDurationCategory ? (
              <p className="text-7xl font-black leading-none text-amber sm:text-9xl">{formattedDuration}</p>
            ) : (
              <p className="text-7xl font-black leading-none text-amber sm:text-9xl">{song.year}</p>
            )}

            <div className="flex w-full flex-col items-center gap-5 sm:flex-row sm:justify-center sm:text-left">
              <div className="relative h-28 w-28 shrink-0 overflow-hidden rounded-2xl bg-gradient-to-br from-[#3c2a7a] to-violet-soft sm:h-36 sm:w-36">
                {song.imageUrl && <Image src={song.imageUrl} alt="" fill sizes="144px" className="object-cover" />}
              </div>
              <div className="min-w-0">
                <p className="break-words text-2xl font-bold sm:text-4xl">{song.name}</p>
                <p className="mt-2 break-words text-lg text-muted sm:text-2xl">{song.artist}</p>
                <p className="mt-2 text-sm text-muted">
                  {isDurationCategory ? `Año: ${song.year}` : `Duración: ${formattedDuration}`}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={mainAction}
              disabled={!playbackReady}
              className="w-full max-w-md rounded-full bg-lime py-5 text-xl font-black text-background transition hover:brightness-110 disabled:opacity-40 sm:text-2xl"
            >
              {playbackReady ? "↻ Girar nuevamente" : accessMode === "guest" ? "Preparando Embed…" : "Conecta Spotify para continuar"}
            </button>
            {accessMode === "spotify" && playerStatus !== "ready" && (
              <button
                type="button"
                onClick={reconectar}
                disabled={reconnecting || playerStatus === "loading" || playerStatus === "connecting"}
                className="rounded-full border border-violet/60 px-5 py-3 font-semibold text-foreground disabled:opacity-40"
              >
                {reconnecting || playerStatus === "connecting" ? "Conectando…" : "Reconectar Spotify"}
              </button>
            )}
            {(error || playerError) && <p className="text-sm text-rose">{error ?? playerError}</p>}
          </section>
        </div>
      )}
      <div
        className={`fixed inset-0 z-50 flex items-end justify-center bg-black/75 sm:items-center sm:p-4 ${
          cartillasOpen ? "" : "hidden"
        }`}
        onClick={() => setCartillasOpen(false)}
      >
        <div
          role="dialog"
          aria-modal="true"
          onClick={(e) => e.stopPropagation()}
          className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-t-3xl border border-line bg-background p-5 sm:rounded-3xl"
        >
          <div className="mb-4 flex items-center justify-between">
            <p className="text-xs tracking-[0.2em] text-muted">CARTONES</p>
            <button
              type="button"
              onClick={() => setCartillasOpen(false)}
              className="rounded-full border border-line px-4 py-2 text-sm text-muted transition hover:text-foreground"
            >
              Cerrar
            </button>
          </div>
          <CartillasPanel />
        </div>
      </div>
      <ComoSeJuegaModal open={comoJugarOpen} onClose={() => setComoJugarOpen(false)} />
      {playlist && (
        <div
          className={`fixed inset-0 z-50 flex items-end justify-center bg-black/75 sm:hidden ${
            ajustesOpen ? "" : "hidden"
          }`}
          onClick={() => setAjustesOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="ajustes-title"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-h-[90dvh] overflow-y-auto rounded-t-3xl border border-line bg-background p-5"
          >
            <div className="mb-4 flex items-center justify-between">
              <p id="ajustes-title" className="text-xs tracking-[0.2em] text-muted">AJUSTES DE PARTIDA</p>
              <button
                type="button"
                onClick={() => setAjustesOpen(false)}
                className="rounded-full border border-line px-4 py-2 text-sm text-muted transition hover:text-foreground"
              >
                Cerrar
              </button>
            </div>
            <div className="flex flex-col gap-4 rounded-2xl border border-line bg-card p-4">
              <div className="min-w-0">
                <p className="text-xs tracking-[0.2em] text-muted">
                  {accessMode === "guest" ? "PLAYLIST PÚBLICA · INVITADO" : "PLAYLIST ACTIVA · SPOTIFY"}
                </p>
                <p className="truncate text-lg font-bold">{playlist.name}</p>
                <p className="text-xs text-muted" aria-live="polite">{playerStatusLabel}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                {accessMode === "spotify" && playerStatus !== "ready" && (
                  <button
                    type="button"
                    onClick={() => {
                      setAjustesOpen(false);
                      void reconectar();
                    }}
                    disabled={locked || reconnecting || playerStatus === "loading" || playerStatus === "connecting"}
                    className="rounded-full border border-violet/60 px-4 py-2 text-sm text-foreground transition hover:bg-violet/20 disabled:opacity-40"
                  >
                    Reintentar conexión
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setAjustesOpen(false);
                    changePlaylist();
                  }}
                  disabled={locked}
                  className="rounded-full border border-line px-4 py-2 text-sm text-muted transition hover:text-foreground disabled:opacity-40"
                >
                  Cambiar playlist
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAjustesOpen(false);
                    changeAccessMode();
                  }}
                  disabled={locked}
                  className="rounded-full border border-line px-4 py-2 text-sm text-muted transition hover:text-foreground disabled:opacity-40"
                >
                  Cambiar modo
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
