"use client";

import { Suspense, use, useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import Image from "next/image";
import Link from "next/link";
import { CLIP_MS, difficultyChipClass, difficultyOf } from "@/lib/game";

type BoardCard = {
  id: string;
  name: string;
  artist: string;
  year: number;
  imageUrl: string | null;
  spotifyTrackId: string;
  startMs: number;
};

type GameState = {
  playlist: { name: string; image: string | null } | null;
  game: {
    id: string;
    status: "playing" | "won" | "lost";
    levels: number;
    initialCards: number;
    maxFailures: number;
    failures: number;
  };
  board: BoardCard[];
  discarded: BoardCard[];
  pending: number;
  current: { id: string; spotifyTrackId: string; startMs: number } | null;
};

type PlaceResult = {
  correct: boolean;
  reveal: { name: string; artist: string; year: number; imageUrl: string | null };
};

type SpotifyPlayer = {
  connect(): Promise<boolean>;
  disconnect(): void;
  pause(): Promise<void>;
  resume(): Promise<void>;
  addListener(event: string, cb: (arg: { device_id: string }) => void): boolean;
};

declare global {
  interface Window {
    Spotify?: {
      Player: new (options: {
        name: string;
        getOAuthToken: (cb: (token: string) => void) => void;
        volume?: number;
      }) => SpotifyPlayer;
    };
    onSpotifyWebPlaybackSDKReady?: () => void;
  }
}

const DISC_BG =
  "conic-gradient(from 0deg, transparent 0deg, rgba(255,255,255,0.14) 35deg, transparent 80deg, transparent 180deg, rgba(255,255,255,0.08) 215deg, transparent 260deg), repeating-radial-gradient(circle at center, #15151f 0 2px, #0b0b12 3px 4px)";

const WAVE = Array.from({ length: 44 }, (_, i) => 18 + Math.round(Math.abs(Math.sin(i * 0.63)) * 70));

export default function GamePage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<main className="p-6 text-center text-muted">Cargando…</main>}>
      <GameView params={params} />
    </Suspense>
  );
}

function GameView({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [state, setState] = useState<GameState | null>(null);
  const [result, setResult] = useState<PlaceResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [spinning, setSpinning] = useState(false);
  const [loadingTrack, setLoadingTrack] = useState(false);
  const [boardPlayingId, setBoardPlayingId] = useState<string | null>(null);
  const boardTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [paused, setPaused] = useState(false);
  const [detail, setDetail] = useState<BoardCard | null>(null);
  const [endDismissed, setEndDismissed] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [tick, setTick] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const playerRef = useRef<SpotifyPlayer | null>(null);
  const deviceIdRef = useRef<string | null>(null);
  const stopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!spinning && !loadingTrack) return;
    const interval = setInterval(() => {
      setTick((t) => t + 1);
      setElapsed((e) => Math.min(e + 0.2, CLIP_MS / 1000));
    }, 200);
    return () => clearInterval(interval);
  }, [spinning, loadingTrack]);

  const fetchState = useCallback(async () => {
    const res = await fetch(`/api/games/${id}`);
    if (res.status === 401) {
      window.location.assign("/");
      return null;
    }
    if (!res.ok) throw new Error("No se pudo cargar la partida");
    return (await res.json()) as GameState;
  }, [id]);

  const refresh = useCallback(async () => {
    const data = await fetchState();
    if (data) setState(data);
    return data;
  }, [fetchState]);

  useEffect(() => {
    fetchState()
      .then((data) => data && setState(data))
      .catch((e) => setError((e as Error).message));
  }, [fetchState]);

  useEffect(() => {
    window.onSpotifyWebPlaybackSDKReady = () => {
      const player = new window.Spotify!.Player({
        name: "MeloMania",
        volume: 0.8,
        getOAuthToken: async (cb) => {
          const res = await fetch("/api/spotify/token");
          const data = await res.json();
          cb(data.accessToken);
        },
      });
      player.addListener("ready", ({ device_id }) => {
        deviceIdRef.current = device_id;
      });
      player.addListener("not_ready", () => {
        deviceIdRef.current = null;
      });
      playerRef.current = player;
    };

    if (!document.getElementById("spotify-sdk")) {
      const script = document.createElement("script");
      script.id = "spotify-sdk";
      script.src = "https://sdk.scdn.co/spotify-player.js";
      script.async = true;
      document.body.appendChild(script);
    } else if (window.Spotify) {
      window.onSpotifyWebPlaybackSDKReady();
    }

    return () => {
      playerRef.current?.disconnect();
      playerRef.current = null;
    };
  }, []);

  // Debe llamarse desde un toque del usuario: Safari/iOS no reproduce audio sin gesto.
  async function ensureDevice() {
    const player = playerRef.current;
    if (!player) throw new Error("El reproductor de Spotify todavía no está listo");
    if (!deviceIdRef.current) {
      const connected = await player.connect();
      if (!connected) throw new Error("No se pudo conectar el reproductor de Spotify");
    }
    for (let i = 0; i < 25 && !deviceIdRef.current; i++) {
      await new Promise((r) => setTimeout(r, 200));
    }
    if (!deviceIdRef.current) throw new Error("El reproductor de Spotify no respondió");
  }

  async function playTrack(spotifyTrackId: string, startMs: number, source: "main" | "board" = "main") {
    const deviceId = deviceIdRef.current;
    if (!deviceId) throw new Error("El reproductor de la web no está activo");

    const tokenRes = await fetch("/api/spotify/token");
    if (!tokenRes.ok) throw new Error("Sesión de Spotify caducada");
    const { accessToken } = await tokenRes.json();
    const headers = { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" };

    // Hace que este navegador sea el dispositivo activo, para no sonar en otro Spotify.
    const transfer = await fetch("https://api.spotify.com/v1/me/player", {
      method: "PUT",
      headers,
      body: JSON.stringify({ device_ids: [deviceId], play: false }),
    });
    if (transfer.status === 404) {
      throw new Error(
        "Spotify no reconoce este reproductor. Cierra sesión en /api/auth/logout, vuelve a entrar y confirma que la cuenta tiene Premium.",
      );
    }

    const res = await fetch(`https://api.spotify.com/v1/me/player/play?device_id=${deviceId}`, {
      method: "PUT",
      headers,
      body: JSON.stringify({ uris: [`spotify:track:${spotifyTrackId}`], position_ms: startMs }),
    });
    if (res.status === 403) throw new Error("Spotify necesita una cuenta Premium para reproducir");
    if (!res.ok && res.status !== 204) throw new Error(`No se pudo reproducir (${res.status})`);

    if (source === "board") {
      if (boardTimerRef.current) clearTimeout(boardTimerRef.current);
      boardTimerRef.current = setTimeout(() => {
        playerRef.current?.pause();
        setBoardPlayingId(null);
      }, CLIP_MS);
      return;
    }

    if (stopTimerRef.current) clearTimeout(stopTimerRef.current);
    setElapsed(0);
    setPaused(false);
    setLoadingTrack(false);
    setSpinning(true);
    armStopTimer(CLIP_MS);
  }

  function armStopTimer(ms: number) {
    if (stopTimerRef.current) clearTimeout(stopTimerRef.current);
    stopTimerRef.current = setTimeout(() => {
      playerRef.current?.pause();
      setSpinning(false);
      setPaused(false);
    }, ms);
  }

  async function pausePlayback() {
    if (stopTimerRef.current) clearTimeout(stopTimerRef.current);
    setSpinning(false);
    setPaused(true);
    await playerRef.current?.pause();
  }

  async function resumePlayback() {
    const remaining = Math.max(0, CLIP_MS - elapsed * 1000);
    if (remaining === 0) return;
    setPaused(false);
    setSpinning(true);
    armStopTimer(remaining);
    await playerRef.current?.resume();
  }

  function mainAction() {
    if (spinning) return void pausePlayback();
    if (paused) return void run(resumePlayback);
    if (state?.current) return replay();
    drawCard();
  }

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (e) {
      setSpinning(false);
      setLoadingTrack(false);
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function drawCard() {
    setLoadingTrack(true);
    run(async () => {
      await ensureDevice();
      setResult(null);
      const res = await fetch(`/api/games/${id}/draw`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "No se pudo sacar una canción");
      await refresh();
      await playTrack(data.current.spotifyTrackId, data.current.startMs);
    });
  }

  // Suena aparte: no cambia el estado del reproductor de la canción activa.
  function playBoardCard(card: BoardCard) {
    if (stopTimerRef.current) clearTimeout(stopTimerRef.current);
    setSpinning(false);
    setPaused(false);
    setLoadingTrack(false);
    setBoardPlayingId(card.id);
    run(async () => {
      try {
        await ensureDevice();
        await playTrack(card.spotifyTrackId, card.startMs, "board");
      } catch (e) {
        setBoardPlayingId(null);
        throw e;
      }
    });
  }

  function replay() {
    if (!state?.current) return;
    setLoadingTrack(true);
    run(async () => {
      await ensureDevice();
      await playTrack(state.current!.spotifyTrackId, state.current!.startMs);
    });
  }

  function place(position: number) {
    run(async () => {
      if (stopTimerRef.current) clearTimeout(stopTimerRef.current);
      setSpinning(false);
      setPaused(false);
      await playerRef.current?.pause();
      const res = await fetch(`/api/games/${id}/place`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ position }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "No se pudo colocar la canción");
      setResult({ correct: data.correct, reveal: data.reveal });
      await refresh();
    });
  }

  if (!state) {
    return <main className="p-6 text-center text-muted">{error ?? "Cargando…"}</main>;
  }

  const { game, board, discarded, pending, current } = state;
  const playing = game.status === "playing";
  const remaining = pending + (current ? 1 : 0);
  const round = board.length + discarded.length + 1;
  const lives = Math.max(0, game.maxFailures - game.failures);

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-8 px-4 pb-16 pt-4 lg:px-10 lg:pt-6">
      <header className="flex items-center justify-between">
        <Link
          href="/solitario"
          className="inline-flex items-center gap-2 rounded-full border border-line bg-card px-4 py-2 text-sm font-medium text-foreground transition hover:border-violet/60"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
            <path d="M19 12H5M11 6l-6 6 6 6" />
          </svg>
          Partidas
        </Link>
        <span className="text-xs tracking-[0.2em] text-muted">MELOMANIA</span>
      </header>

      <section className="flex flex-col gap-4">
        <p className="flex items-center gap-2 text-xs font-semibold tracking-[0.25em] text-violet-soft">
          <span className="h-2 w-2 rounded-full bg-lime" /> DALE PLAY A TU INTUICIÓN
        </p>
        <h1 className="text-5xl font-black leading-[0.95] tracking-tight sm:text-7xl">
          Un hit. Un lugar.
          <span className="block text-lime">¿En qué año sonó?</span>
        </h1>
        <p className="text-muted">Escucha la canción y encuentra su lugar en el tiempo.</p>
      </section>

      <div className="grid min-w-0 grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
        <div className="sticky top-0 z-40 order-first flex flex-col gap-4 lg:static lg:order-none">
          <div className="flex items-center gap-4 rounded-2xl border border-violet/60 bg-card/95 p-3 shadow-[0_0_40px_-12px_rgba(124,92,255,0.7)] backdrop-blur lg:hidden">
            <span
              className={`relative h-12 w-12 shrink-0 rounded-full ${
                spinning ? "animate-spin" : loadingTrack ? "animate-pulse" : ""
              }`}
              style={{ animationDuration: "5s", animationTimingFunction: "linear", background: DISC_BG }}
            >
              <span className="absolute left-1/2 top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full bg-violet" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-xs tracking-[0.2em] text-muted">CANCIÓN {String(round).padStart(2, "0")}</p>
              <p className="truncate text-sm font-semibold">
                {loadingTrack
                  ? "Cargando canción…"
                  : spinning
                    ? "Reproduciendo…"
                    : paused
                      ? "En pausa"
                      : current
                        ? "Lista para escuchar"
                        : "¿Te suena?"}
              </p>
            </div>
            <button
              type="button"
              onClick={mainAction}
              disabled={busy || !playing || (!current && pending === 0)}
              aria-label={spinning ? "Pausar" : paused ? "Reanudar" : "Escuchar canción"}
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-lime text-background disabled:opacity-40"
            >
              {spinning ? (
                <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                  <path d="M6 4h4v16H6zM14 4h4v16h-4z" />
                </svg>
              ) : (
                <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                  <path d="M7 4.5v15l12-7.5z" />
                </svg>
              )}
            </button>
          </div>

          <section className="hidden flex-col rounded-3xl border border-violet/60 bg-card p-4 shadow-[0_0_60px_-20px_rgba(124,92,255,0.7)] lg:flex lg:p-6">
            <div className="flex items-center justify-between">
              <p className="text-xs tracking-[0.2em] text-muted">AHORA SUENA</p>
              <div className="flex items-center gap-2">
                <span className="rounded-md bg-violet/25 px-3 py-1 text-xs tracking-widest text-violet-soft">
                  CANCIÓN {String(round).padStart(2, "0")}
                </span>
              </div>
            </div>

            <div className="mt-2 flex items-center gap-4 lg:flex-col lg:gap-0">
            <div className="relative aspect-square w-24 shrink-0 lg:mx-auto lg:my-8 lg:w-full lg:max-w-[260px]">
              <div className="absolute inset-0 rounded-full border border-violet/20" />
              <div
                className={`absolute inset-4 rounded-full ${
                  spinning ? "animate-spin" : loadingTrack ? "animate-pulse" : ""
                }`}
                style={{
                  animationDuration: "5s",
                  animationTimingFunction: "linear",
                  background: DISC_BG,
                }}
              />
              <div className="absolute left-1/2 top-1/2 flex h-[45%] w-[45%] -translate-x-1/2 -translate-y-1/2 flex-col items-center justify-center rounded-full bg-violet text-center text-[7px] font-semibold tracking-widest lg:h-24 lg:w-24 lg:text-[10px]">
                <span className="text-2xl leading-none">♪</span>
                <span className="mt-1">MELOMANIA</span>
              </div>
            </div>

            <div className="min-w-0">
              <h2 className="text-2xl font-bold lg:text-center lg:text-3xl">¿Te suena?</h2>
              <p className="mt-1 text-sm text-muted lg:mt-2 lg:text-center">El próximo viaje empieza con un play.</p>
            </div>
            </div>

            <div className="mt-6 flex h-14 items-center justify-between gap-[3px]">
              {WAVE.map((h, i) => (
                <span
                  key={i}
                  className="w-[3px] rounded-full bg-violet transition-[height] duration-200"
                  style={{
                    height: `${
                      spinning || loadingTrack
                        ? Math.round(h * (0.35 + 0.65 * Math.abs(Math.sin((tick + i) * 0.8))))
                        : h
                    }%`,
                    opacity: current ? 1 : 0.45,
                  }}
                />
              ))}
            </div>
            <div className="mt-2 flex justify-between text-xs text-muted">
              <span>0:{String(Math.floor(elapsed)).padStart(2, "0")}</span>
              <span>0:{String(Math.round(CLIP_MS / 1000)).padStart(2, "0")}</span>
            </div>

            <button
              onClick={mainAction}
              disabled={busy || !playing || (!current && pending === 0)}
              className="mt-6 flex items-center justify-center gap-3 rounded-full bg-lime py-4 text-lg font-bold text-background transition disabled:opacity-40"
            >
              {spinning ? (
                <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                  <path d="M6 4h4v16H6zM14 4h4v16h-4z" />
                </svg>
              ) : (
                <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                  <path d="M7 4.5v15l12-7.5z" />
                </svg>
              )}
              {busy
                ? "Cargando canción…"
                : spinning
                  ? "Pausar"
                  : paused
                    ? "Reanudar"
                    : "Escuchar canción"}
            </button>

            {current && (
              <button
                onClick={replay}
                disabled={busy}
                className="mt-4 self-center text-sm text-muted underline-offset-4 hover:text-foreground hover:underline disabled:opacity-40"
              >
                Reproducir de nuevo
              </button>
            )}

            <div className="mt-6 hidden border-t border-line pt-4 text-center text-sm text-muted lg:block">
              Sube el volumen. Baja las dudas.
            </div>
          </section>

          <section className="hidden gap-4 rounded-2xl border border-line bg-card p-5 lg:flex">
            <div className="text-violet-soft">✦</div>
            <div>
              <p className="font-semibold">Confía en tu oído</p>
              <p className="mt-1 text-sm leading-relaxed text-muted">
                El sonido, el estilo o un recuerdo pueden llevarte al año correcto.
              </p>
            </div>
          </section>
        </div>

        <section className="flex flex-col rounded-3xl border border-line bg-card">
          <div className="flex flex-col gap-5 p-6">
            <div className="flex items-center gap-4">
              <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-xl bg-gradient-to-br from-[#3c2a7a] to-violet-soft">
                {state.playlist?.image && (
                  <Image src={state.playlist.image} alt="" fill sizes="64px" className="object-cover" />
                )}
              </div>
              <div className="min-w-0">
                <p className="text-xs tracking-[0.2em] text-muted">TU MIX, EN ORDEN</p>
                <p className="truncate text-lg font-bold">{state.playlist?.name ?? "Playlist"}</p>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <h2 className="text-3xl font-bold">Línea del tiempo</h2>
              <span className="rounded-md bg-violet/25 px-2.5 py-1 text-sm text-violet-soft">{board.length}</span>
            </div>

            <div className="flex items-center justify-between rounded-2xl border border-line p-4">
              <div className="flex items-center gap-3 text-sm text-muted">
                <span>Fallos</span>
                <span className="flex gap-1 text-violet">
                  {Array.from({ length: game.maxFailures }).map((_, i) => (
                    <Heart key={i} filled={i < lives} />
                  ))}
                </span>
                <span>
                  {game.failures}/{game.maxFailures}
                </span>
              </div>
              <div className="flex items-center gap-2 text-sm">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" className="text-lime" aria-hidden>
                  <circle cx="12" cy="12" r="9" />
                  <circle cx="12" cy="12" r="3" />
                  <path d="M9.5 12a2.5 2.5 0 0 1 5 0" />
                </svg>
                <span className="font-bold">{remaining}</span> <span className="text-muted">por descubrir</span>
              </div>
            </div>

            <p className="text-sm text-muted">
              <span className="mr-2 inline-flex h-6 w-6 items-center justify-center rounded-full bg-violet/25 text-xs text-violet-soft">
                {current ? "2" : "1"}
              </span>
              {current ? (
                <>
                  ¿Dónde encaja la canción? <span className="text-foreground">Elige un espacio.</span>
                </>
              ) : playing ? (
                "Saca una canción para empezar."
              ) : (
                "La partida terminó."
              )}
            </p>
          </div>

          <div className="flex flex-col gap-3 px-6 pb-6">
            <div className="flex justify-between text-[10px] tracking-[0.2em] text-muted">
              <span>ANTES</span>
              <span>LOS PRIMEROS HITS</span>
            </div>

            <ol className="relative flex flex-col pl-8">
              <span className="absolute bottom-0 left-3 top-0 w-px bg-line" />
              {Array.from({ length: board.length + 1 }).map((_, index) => (
                <li key={`slot-${index}`} className="flex flex-col gap-3">
                  {current ? (
                    <button
                      disabled={busy}
                      onClick={() => place(index)}
                      className="flex items-center justify-center gap-2 rounded-xl border border-dashed border-line py-3 text-sm font-medium text-muted transition hover:border-lime/60 hover:bg-lime/10 hover:text-lime disabled:opacity-40"
                    >
                      <span className="text-lg leading-none">+</span> Colocar aquí
                    </button>
                  ) : (
                    <div className="h-px border-t border-dashed border-line" />
                  )}
                  {board[index] && (
                    <div className="relative min-w-0">
                      <span className="absolute -left-[1.625rem] top-1/2 h-3 w-3 -translate-y-1/2 rounded-full border-2 border-lime bg-background" />
                      <TimelineCard
                        card={board[index]}
                        position={index}
                        onOpen={() => setDetail(board[index])}
                        onPlay={() => playBoardCard(board[index])}
                        playing={boardPlayingId === board[index].id}
                        disabled={busy}
                      />
                    </div>
                  )}
                </li>
              ))}
            </ol>

            <div className="flex justify-between text-[10px] tracking-[0.2em] text-muted">
              <span>DESPUÉS</span>
              <span>LOS NUEVOS CLÁSICOS</span>
            </div>
          </div>

          <div className="flex flex-col gap-3 border-t border-line p-6">
            {!playing && (
              <div
                className={`rounded-xl p-4 text-center font-semibold ${
                  game.status === "won" ? "bg-lime text-background" : "bg-rose text-background"
                }`}
              >
                {game.status === "won" ? "¡Partida completada!" : "Partida perdida"}
              </div>
            )}

            {playing && !current && !result && (
              <p className="text-center text-sm text-muted">Pulsa “Escuchar canción” para empezar la ronda.</p>
            )}

            {error && <p className="text-center text-sm text-rose">{error}</p>}

            {discarded.length > 0 && (
              <details className="text-sm text-muted">
                <summary className="cursor-pointer">Descartadas ({discarded.length})</summary>
                <ul className="mt-2 flex flex-col gap-1">
                  {discarded.map((c) => (
                    <li key={c.id}>
                      {c.year} · {c.name} — {c.artist}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        </section>
      </div>

      {result && <ResultModal result={result} onClose={() => setResult(null)} />}

      {!playing && !result && !endDismissed && (
        <EndModal
          won={game.status === "won"}
          difficulty={difficultyOf(game.levels, game.initialCards)}
          difficultyClass={difficultyChipClass(difficultyOf(game.levels, game.initialCards))}
          cards={board.length}
          failures={game.failures}
          maxFailures={game.maxFailures}
          onClose={() => setEndDismissed(true)}
        />
      )}

      {detail && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          onClick={() => setDetail(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            className="w-full max-w-sm rounded-3xl border border-violet/50 bg-card p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <p className="text-xs tracking-[0.2em] text-muted">CANCIÓN</p>
            {detail.imageUrl && (
              <div className="relative mt-4 aspect-square w-full overflow-hidden rounded-2xl">
                <Image src={detail.imageUrl} alt="" fill sizes="384px" className="object-cover" />
              </div>
            )}
            <p className="mt-4 text-6xl font-black text-amber">{detail.year}</p>
            <h3 className="mt-4 break-words text-xl font-bold">{detail.name}</h3>
            <p className="mt-1 break-words text-muted">{detail.artist}</p>
            <button
              onClick={() => setDetail(null)}
              className="mt-6 w-full rounded-full bg-lime py-3 font-semibold text-background"
            >
              Cerrar
            </button>
          </div>
        </div>
      )}
    </main>
  );
}

function TimelineCard({
  card,
  position,
  onOpen,
  onPlay,
  playing,
  disabled,
}: {
  card: BoardCard;
  position: number;
  onOpen: () => void;
  onPlay: () => void;
  playing: boolean;
  disabled: boolean;
}) {
  const accent = position % 2 === 0 ? "text-amber" : "text-violet-soft";
  const cover = position % 2 === 0
    ? "bg-gradient-to-br from-[#6b3b1d] to-amber"
    : "bg-gradient-to-br from-[#3c2a7a] to-violet-soft";

  return (
    <div className="flex w-full min-w-0 items-center gap-4 rounded-2xl border border-line bg-card-soft p-4 transition hover:border-violet/60">
      <button type="button" onClick={onOpen} className="flex min-w-0 flex-1 items-center gap-4 text-left">
        <div className={`relative flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-xl ${cover}`}>
          {card.imageUrl ? (
            <Image src={card.imageUrl} alt="" fill sizes="80px" className="object-cover" />
          ) : (
            <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.3" className="text-white/80">
              <circle cx="12" cy="12" r="9" />
              <circle cx="12" cy="12" r="3" />
            </svg>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p className={`text-4xl font-black leading-none ${accent}`}>{card.year}</p>
          <p className="mt-2 truncate font-semibold">{card.name}</p>
          <p className="truncate text-sm text-muted">{card.artist}</p>
        </div>
      </button>
      <div className="flex shrink-0 flex-col items-center gap-3">
        <span className="text-xs text-muted">{String(position + 1).padStart(2, "0")}</span>
        <button
          type="button"
          onClick={onPlay}
          disabled={disabled}
          aria-label="Reproducir fragmento"
          className={`flex h-9 w-9 items-center justify-center rounded-full transition disabled:opacity-40 ${
            playing ? "animate-pulse bg-lime text-background" : "bg-violet/25 text-violet-soft hover:bg-violet/40"
          }`}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
            <path d="M7 4.5v15l12-7.5z" />
          </svg>
        </button>
        <span className="text-lime">✓</span>
      </div>
    </div>
  );
}

const PARTICLES = Array.from({ length: 18 }, (_, i) => {
  const angle = (i / 18) * Math.PI * 2;
  return {
    dx: Math.round(Math.cos(angle) * 150),
    dy: Math.round(Math.sin(angle) * 150),
    color: ["#c6f753", "#7c5cff", "#f0a868"][i % 3],
    delay: i * 25,
  };
});

function ResultModal({ result, onClose }: { result: PlaceResult; onClose: () => void }) {
  const { correct, reveal } = result;
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
        className={`relative w-full max-w-sm overflow-hidden rounded-3xl border bg-card p-6 text-center ${
          correct ? "border-lime/60" : "border-rose/60"
        }`}
        style={{
          animation: correct
            ? "resultPop 0.5s ease-out"
            : "resultShake 0.6s ease-in-out, resultPop 0.4s ease-out",
        }}
      >
        {correct && <Confetti />}

        <p className={`text-sm font-bold tracking-[0.3em] ${correct ? "text-lime" : "text-rose"}`}>
          {correct ? "¡ACIERTO!" : "FALLO"}
        </p>
        <p className="mt-3 text-6xl font-black text-amber">{reveal.year}</p>
        {reveal.imageUrl && (
          <div className="relative mx-auto mt-4 aspect-square w-40 overflow-hidden rounded-2xl">
            <Image src={reveal.imageUrl} alt="" fill sizes="160px" className="object-cover" />
          </div>
        )}
        <h3 className="mt-4 break-words text-xl font-bold">{reveal.name}</h3>
        <p className="mt-1 break-words text-muted">{reveal.artist}</p>

        <button
          onClick={onClose}
          className={`mt-6 w-full rounded-full py-3 font-semibold text-background ${
            correct ? "bg-lime" : "bg-rose"
          }`}
        >
          Continuar
        </button>
      </div>
    </div>
  );
}

function Confetti() {
  return PARTICLES.map((p, i) => (
    <span
      key={i}
      className="pointer-events-none absolute left-1/2 top-1/3 h-2.5 w-2.5 rounded-full"
      style={
        {
          background: p.color,
          animation: `burst 0.9s ease-out ${p.delay}ms forwards`,
          "--dx": `${p.dx}px`,
          "--dy": `${p.dy}px`,
        } as CSSProperties
      }
    />
  ));
}

function EndModal({
  won,
  difficulty,
  difficultyClass,
  cards,
  failures,
  maxFailures,
  onClose,
}: {
  won: boolean;
  difficulty: string;
  difficultyClass: string;
  cards: number;
  failures: number;
  maxFailures: number;
  onClose: () => void;
}) {
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
        className={`relative w-full max-w-sm overflow-hidden rounded-3xl border bg-card p-6 text-center ${
          won ? "border-lime/60" : "border-rose/60"
        }`}
        style={{ animation: "resultPop 0.5s ease-out" }}
      >
        {won && <Confetti />}

        <p className={`text-sm font-bold tracking-[0.3em] ${won ? "text-lime" : "text-rose"}`}>
          {won ? "PARTIDA GANADA" : "PARTIDA PERDIDA"}
        </p>
        <h3 className="mt-3 text-3xl font-black">{won ? "¡Felicitaciones!" : "Para la otra será"}</h3>
        <p className="mt-3 text-muted">
          {won
            ? "Ordenaste todas las canciones de la partida."
            : "Se acabaron los fallos. ¡Vuelve a intentarlo!"}
        </p>
        <p className="mt-4 text-sm text-muted">
          Dificultad:{" "}
          <span className={`ml-1 inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${difficultyClass}`}>
            {difficulty}
          </span>
        </p>
        <p className="mt-1 text-sm text-muted">
          Canciones en la línea: <span className="font-semibold text-foreground">{cards}</span> · Fallos:{" "}
          <span className="font-semibold text-foreground">
            {failures}/{maxFailures}
          </span>
        </p>

        <div className="mt-6 flex flex-col gap-3">
          <Link href="/solitario" className="rounded-full bg-lime py-3 font-semibold text-background">
            Volver a partidas
          </Link>
          <button onClick={onClose} className="rounded-full border border-line py-3 text-muted">
            Ver tablero
          </button>
        </div>
      </div>
    </div>
  );
}

function Heart({ filled }: { filled: boolean }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill={filled ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" aria-hidden>
      <path d="M12 21s-7-4.4-9.3-9A5.2 5.2 0 0 1 12 6.6 5.2 5.2 0 0 1 21.3 12c-2.3 4.6-9.3 9-9.3 9z" />
    </svg>
  );
}
