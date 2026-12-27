"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { clipStartMs } from "@/lib/game";
import { CATEGORIES, LEVELS, ROUND_MS, type Difficulty } from "@/lib/group";
import { playStop, playTick, unlockSound } from "@/lib/sound";
import { useSpotifyPlayer } from "@/lib/spotify/use-player";
import { CartillasPanel } from "@/components/cartillas-panel";

type Track = {
  id: string;
  name: string;
  artist: string;
  year: number;
  spotifyTrackId: string;
  durationMs: number;
  imageUrl: string | null;
};
type Playlist = { id: string; name: string; image: string | null };
type Phase = "idle" | "spinning" | "playing" | "revealed";

const DISC_BG =
  "conic-gradient(from 0deg, transparent 0deg, rgba(255,255,255,0.14) 35deg, transparent 80deg, transparent 180deg, rgba(255,255,255,0.08) 215deg, transparent 260deg), repeating-radial-gradient(circle at center, #15151f 0 2px, #0b0b12 3px 4px)";

const WAVE = Array.from({ length: 44 }, (_, i) => 18 + Math.round(Math.abs(Math.sin(i * 0.63)) * 70));
const RING_LENGTH = 2 * Math.PI * 20;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export default function GrupoPage() {
  const router = useRouter();
  const { ensureDevice, reconnect, play, pause, resume } = useSpotifyPlayer();
  const [reconnecting, setReconnecting] = useState(false);
  const [cartillasOpen, setCartillasOpen] = useState(false);
  const [playlist, setPlaylist] = useState<{ id: string; name: string } | null>(null);
  const [tracks, setTracks] = useState<Track[]>([]);
  const [loadingTracks, setLoadingTracks] = useState(false);
  const [difficulty, setDifficulty] = useState<Difficulty>("facil");
  const [phase, setPhase] = useState<Phase>("idle");
  const [active, setActive] = useState<number | null>(null);
  const [category, setCategory] = useState<number | null>(null);
  const [song, setSong] = useState<Track | null>(null);
  const [timeLeft, setTimeLeft] = useState(ROUND_MS);
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const playedRef = useRef<Set<string>>(new Set());

  const running = phase === "playing" && !paused && timeLeft > 0;

  useEffect(() => {
    if (!running) return;
    const interval = setInterval(() => setTimeLeft((t) => Math.max(0, t - 100)), 100);
    return () => clearInterval(interval);
  }, [running]);

  useEffect(() => {
    if (phase === "playing" && timeLeft === 0) void pause();
  }, [phase, timeLeft, pause]);

  async function openPlaylist(id: string) {
    setError(null);
    setLoadingTracks(true);
    try {
      const res = await fetch(`/api/playlists/${id}/tracks`);
      if (res.status === 401) return router.push("/");
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "No se pudo cargar la playlist");
      if (data.tracks.length === 0) throw new Error("La playlist no tiene canciones");
      playedRef.current = new Set();
      setTracks(data.tracks);
      setPlaylist({ id, name: data.name });
      resetRound();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoadingTracks(false);
    }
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
    if (tracks.length === 0) return;
    setError(null);
    unlockSound();
    const ready = ensureDevice();
    ready.catch(() => {});
    setPhase("spinning");
    setCategory(null);
    setSong(null);
    setPaused(false);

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

    let pool = tracks.filter((t) => !playedRef.current.has(t.id));
    if (pool.length === 0) {
      playedRef.current.clear();
      pool = tracks;
    }
    const picked = pool[Math.floor(Math.random() * pool.length)];
    playedRef.current.add(picked.id);
    setSong(picked);
    setTimeLeft(ROUND_MS);

    try {
      await ready;
      await play(picked.spotifyTrackId, clipStartMs(picked.id, picked.durationMs));
      setPhase("playing");
    } catch (e) {
      setError((e as Error).message);
      setPhase("idle");
      setCategory(null);
      setSong(null);
    }
  }

  async function reveal() {
    setPhase("revealed");
    setPaused(false);
    setError(null);
    try {
      await pause();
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
      if (paused) {
        await resume();
        setPaused(false);
      } else {
        await pause();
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
      await ensureDevice();
      await play(song.spotifyTrackId, clipStartMs(song.id, song.durationMs));
      if (phase === "playing") {
        setTimeLeft(ROUND_MS);
        setPaused(false);
      }
    } catch (e) {
      setError((e as Error).message);
    }
  }

  function mainAction() {
    if (phase === "idle" || phase === "revealed") return void spin();
    if (phase === "playing") return void reveal();
  }

  if (!playlist) {
    return (
      <PlaylistPicker
        busy={loadingTracks}
        error={error}
        onPick={openPlaylist}
      />
    );
  }

  const locked = phase === "spinning" || phase === "playing";
  const chosen = category !== null ? CATEGORIES[category] : null;
  const timeUp = phase === "playing" && timeLeft === 0;
  const spinningDisc = running;
  const mainLabel =
    phase === "spinning"
      ? "Girando…"
      : phase === "playing"
        ? "Revelar respuesta"
        : phase === "revealed"
          ? "Siguiente ronda"
          : "Girar categorías";

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 pb-16 pt-4 lg:px-10 lg:pt-6">
      <header className="flex items-center justify-between">
        <Link
          href="/"
          className="inline-flex items-center gap-2 rounded-full border border-line bg-card px-4 py-2 text-sm font-medium text-foreground transition hover:border-violet/60"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
            <path d="M19 12H5M11 6l-6 6 6 6" />
          </svg>
          Inicio
        </Link>
        <div className="flex items-center gap-3">
          <span className="text-xs tracking-[0.2em] text-muted">MELOMANIA GRUPO</span>
          <button
            type="button"
            onClick={() => setCartillasOpen(true)}
            className="rounded-full border border-violet/60 px-3 py-1.5 text-xs font-semibold text-foreground transition hover:bg-violet/20"
          >
            Cartillas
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

      <section className="flex items-center justify-between gap-4 rounded-2xl border border-line bg-card p-4">
        <div className="min-w-0">
          <p className="text-xs tracking-[0.2em] text-muted">PLAYLIST ACTIVA</p>
          <p className="truncate text-lg font-bold">{playlist.name}</p>
        </div>
        <div className="flex shrink-0 gap-2">
          <button
            type="button"
            onClick={reconectar}
            disabled={locked || reconnecting}
            className="rounded-full border border-violet/60 px-4 py-2 text-sm text-foreground transition hover:bg-violet/20 disabled:opacity-40"
          >
            {reconnecting ? "Reconectando…" : "Reconectar"}
          </button>
          <button
            type="button"
            onClick={() => {
              setPlaylist(null);
              setTracks([]);
              resetRound();
            }}
            disabled={locked}
            className="rounded-full border border-line px-4 py-2 text-sm text-muted transition hover:text-foreground disabled:opacity-40"
          >
            Cambiar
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
              <span className="text-sm font-bold leading-tight sm:text-base">{c.title}</span>
              {sub && <span className="mt-1 text-xs font-semibold opacity-80 sm:text-sm">{sub}</span>}
            </div>
          );
        })}
      </section>

      <div className="sticky bottom-4 z-30 sm:static">
        <button
          type="button"
          onClick={mainAction}
          disabled={phase === "spinning" || tracks.length === 0}
          className="w-full rounded-full bg-lime py-5 text-xl font-bold text-background shadow-[0_10px_30px_-8px_rgba(0,0,0,0.9)] transition hover:brightness-110 disabled:opacity-40 sm:shadow-none"
        >
          {mainLabel}
        </button>
      </div>

      <section className="flex flex-col gap-6 rounded-3xl border border-violet/60 bg-card p-4 shadow-[0_0_60px_-20px_rgba(124,92,255,0.7)] sm:p-6 lg:p-8">
        <div className="flex items-center justify-between">
          <p className="text-xs tracking-[0.2em] text-muted">AHORA SUENA</p>
          <p className="text-sm text-muted">
            {phase === "idle" && "Gira para empezar"}
            {phase === "spinning" && "Girando…"}
            {phase === "playing" && (timeUp ? "¡Tiempo!" : paused ? "En pausa" : "Escuchad y debatid")}
            {phase === "revealed" && "Respuesta"}
          </p>
        </div>

        <div className="relative">
        <div className="flex flex-col items-center gap-6 sm:flex-row">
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

          <div className="flex w-full min-w-0 flex-1 flex-col items-center gap-4">
            <div className="relative h-20 w-20">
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
              <span className="absolute inset-0 flex items-center justify-center text-xl font-black">
                {Math.ceil(timeLeft / 1000)}
              </span>
            </div>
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

          {phase === "revealed" && song && chosen && (
            <div
              className="absolute inset-0 z-10 flex flex-col justify-center gap-4 rounded-2xl border bg-card/95 p-4 backdrop-blur sm:p-5"
              style={{ borderColor: chosen.color }}
            >
              <p className="text-xs tracking-[0.2em]" style={{ color: chosen.color }}>
                CATEGORÍA
              </p>
              <p className="text-xl font-bold sm:text-2xl">
                {chosen.title}
                {chosen.sub && <span className="ml-2 text-sm font-semibold text-muted sm:text-base">{chosen.sub[difficulty]}</span>}
              </p>
              <div className="flex items-center gap-4">
                <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-xl bg-gradient-to-br from-[#3c2a7a] to-violet-soft sm:h-24 sm:w-24">
                  {song.imageUrl && <Image src={song.imageUrl} alt="" fill sizes="96px" className="object-cover" />}
                </div>
                <div className="min-w-0">
                  <p className="text-4xl font-black text-amber sm:text-5xl">{song.year}</p>
                  <p className="mt-1 break-words text-base font-semibold sm:mt-2 sm:text-lg">{song.name}</p>
                  <p className="break-words text-sm text-muted sm:text-base">{song.artist}</p>
                </div>
              </div>
            </div>
          )}
        </div>

        {song && (phase === "playing" || phase === "revealed") && (
          <div className="flex gap-3">
            {!timeUp && (
              <button
                type="button"
                onClick={togglePause}
                className="flex-1 rounded-full border border-violet/60 py-3 font-semibold text-foreground transition hover:bg-violet/20"
              >
                {paused ? "▶ Reanudar" : "⏸ Pausar"}
              </button>
            )}
            <button
              type="button"
              onClick={replay}
              className="flex-1 rounded-full border border-line py-3 font-semibold text-muted transition hover:text-foreground"
            >
              ↺ Reproducir de nuevo
            </button>
          </div>
        )}

        {error && <p className="text-center text-sm text-rose">{error}</p>}
      </section>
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
            <p className="text-xs tracking-[0.2em] text-muted">CARTILLAS</p>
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
    </main>
  );
}

function PlaylistPicker({
  busy,
  error,
  onPick,
}: {
  busy: boolean;
  error: string | null;
  onPick: (id: string) => Promise<void>;
}) {
  const router = useRouter();
  const [presets, setPresets] = useState<Playlist[]>([]);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [loadingLists, setLoadingLists] = useState(true);
  const [url, setUrl] = useState("");
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);

  useEffect(() => {
    async function load() {
      try {
        const res = await fetch("/api/playlists");
        if (res.status === 401) return router.push("/");
        if (!res.ok) throw new Error("No se pudieron cargar tus playlists");
        const data = await res.json();
        setPresets(data.presets);
        setPlaylists(data.playlists);
      } catch (e) {
        setImportError((e as Error).message);
      } finally {
        setLoadingLists(false);
      }
    }
    load();
  }, [router]);

  async function importPlaylist(input: string) {
    setImporting(true);
    setImportError(null);
    try {
      const res = await fetch("/api/playlists/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: input }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "No se pudo importar");
      await onPick(data.playlistId);
    } catch (e) {
      setImportError((e as Error).message);
    } finally {
      setImporting(false);
    }
  }

  const disabled = busy || importing;
  const message = importError ?? error;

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

      <section className="flex flex-col gap-4 rounded-3xl border border-line bg-card p-5">
        <div>
          <p className="text-xs tracking-[0.2em] text-muted">JUGAR EN GRUPO</p>
          <p className="mt-1 text-sm text-muted">Elige la playlist de la ronda</p>
        </div>

        {loadingLists || busy ? (
          <p className="py-6 text-center text-sm text-muted">{busy ? "Cargando playlist…" : "Cargando tus playlists…"}</p>
        ) : (
          <div className="flex max-h-72 flex-col gap-2 overflow-y-auto">
            {[...presets, ...playlists].map((p) => (
              <button
                key={p.id}
                disabled={disabled}
                onClick={() => importPlaylist(p.id)}
                className="flex items-center gap-3 rounded-2xl border border-line bg-card-soft p-2 text-left transition hover:border-violet/60 disabled:opacity-40"
              >
                <span className="relative h-12 w-12 shrink-0 overflow-hidden rounded-xl bg-gradient-to-br from-[#3c2a7a] to-violet-soft">
                  {p.image && <Image src={p.image} alt="" fill sizes="48px" className="object-cover" />}
                </span>
                <span className="min-w-0 flex-1 truncate font-medium">{p.name}</span>
              </button>
            ))}
          </div>
        )}

        <p className="text-sm text-muted">…o pega la URL de una playlist</p>
        <div className="flex gap-2">
          <input
            className="min-w-0 flex-1 rounded-xl border border-line bg-background px-3 py-2 text-foreground placeholder:text-muted/60"
            placeholder="https://open.spotify.com/playlist/…"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
          />
          <button
            disabled={disabled || !url}
            onClick={() => importPlaylist(url)}
            className="rounded-xl bg-violet px-5 font-semibold text-foreground disabled:opacity-40"
          >
            Usar
          </button>
        </div>

        {importing && <p className="text-center text-sm text-muted">Importando playlist…</p>}
        {message && <p className="text-sm text-rose">{message}</p>}
      </section>
    </main>
  );
}
