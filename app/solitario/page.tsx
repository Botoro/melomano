"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { difficultyChipClass, difficultyOf } from "@/lib/game";
import { PlaylistPicker, type ImportedPlaylist } from "@/components/playlist-picker";

type GameSummary = {
  id: string;
  status: "playing" | "won" | "lost";
  levels: number;
  initial_cards: number;
  failures: number;
  max_failures: number;
  hits: number;
  playlists: { name: string } | null;
};

const DISC_BG =
  "conic-gradient(from 0deg, transparent 0deg, rgba(255,255,255,0.14) 35deg, transparent 80deg, transparent 180deg, rgba(255,255,255,0.08) 215deg, transparent 260deg), repeating-radial-gradient(circle at center, #15151f 0 2px, #0b0b12 3px 4px)";

export default function Home() {
  const router = useRouter();
  const [loggedIn, setLoggedIn] = useState<boolean | null>(null);
  const [loadingGames, setLoadingGames] = useState(true);
  const [games, setGames] = useState<GameSummary[]>([]);
  const [selected, setSelected] = useState<ImportedPlaylist | null>(null);
  const [levels, setLevels] = useState(10);
  const [maxFailures, setMaxFailures] = useState(3);
  const [initialCards, setInitialCards] = useState(1);
  const [busy, setBusy] = useState(false);
  const configRef = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<GameSummary | null>(null);

  async function confirmDelete() {
    if (!pendingDelete) return;
    const gameId = pendingDelete.id;
    setPendingDelete(null);
    setDeletingId(gameId);
    try {
      const res = await fetch(`/api/games/${gameId}`, { method: "DELETE" });
      if (!res.ok) throw new Error((await res.json()).error ?? "No se pudo eliminar");
      setGames((prev) => prev.filter((g) => g.id !== gameId));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setDeletingId(null);
    }
  }

  useEffect(() => {
    async function init() {
      const me = await fetch("/api/me");
      setLoggedIn(me.ok);
      if (!me.ok) {
        setLoadingGames(false);
        return;
      }
      try {
        const g = await fetch("/api/games");
        if (g.ok) {
          const data = await g.json();
          setGames(Array.isArray(data.games) ? data.games : []);
        }
      } finally {
        setLoadingGames(false);
      }
    }
    init();
  }, []);

  useEffect(() => {
    if (selected) {
      configRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      configRef.current?.focus({ preventScroll: true });
    }
  }, [selected]);

  async function createGame() {
    if (!selected) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/games", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ playlistId: selected.playlistId, levels, maxFailures, initialCards }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "No se pudo crear la partida");
      setBusy(false);
      router.push(`/games/${data.gameId}`);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  if (loggedIn === null) {
    return (
      <main className="flex min-h-dvh items-center justify-center">
        <Loader label="Cargando…" />
      </main>
    );
  }

  if (!loggedIn) {
    return (
      <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col items-center justify-center gap-8 px-6 text-center">
        <Hero />
        <Suspense fallback={null}>
          <LoginErrorMessage />
        </Suspense>
        <a
          href="/api/auth/login?returnTo=%2Fsolitario"
          className="w-full rounded-full bg-lime py-4 text-lg font-bold text-background transition hover:brightness-110"
        >
          Iniciar sesión con Spotify
        </a>
      </main>
    );
  }

  const statusLabel = (g: GameSummary) =>
    g.status === "playing" ? "En curso" : g.status === "won" ? "Ganada" : "Perdida";
  const statusClass = (g: GameSummary) =>
    g.status === "playing"
      ? "bg-violet/25 text-violet-soft"
      : g.status === "won"
        ? "bg-lime/20 text-lime"
        : "bg-rose/20 text-rose";
  return (
    <main className="mx-auto flex w-full max-w-md flex-col gap-6 px-4 pb-16 pt-6">
      <header className="flex items-center justify-between">
        <span className="text-xs tracking-[0.2em] text-muted">MELOMANIA</span>
        <a
          href="/api/auth/logout"
          className="rounded-full border border-line bg-card px-4 py-2 text-sm text-foreground transition hover:border-violet/60"
        >
          Salir
        </a>
      </header>

      <Hero />

      <PlaylistPicker
        title="NUEVA PARTIDA"
        subtitle="Elige la playlist para tu partida"
        returnTo="/solitario"
        continueLabel="Continuar a la configuración"
        busy={busy}
        error={null}
        onPick={(playlist) => {
          setSelected(playlist);
          setError(null);
        }}
      />

      {selected && (
        <section
          ref={configRef}
          tabIndex={-1}
          className="flex scroll-mt-6 flex-col gap-4 rounded-3xl border border-violet/60 bg-card p-5 outline-none"
        >
          <div>
            <p className="text-xs tracking-[0.2em] text-muted">CONFIGURAR PARTIDA</p>
            <p className="mt-1 font-semibold">
              {selected.name}{" "}
              <span className="text-sm font-normal text-muted">({selected.trackCount} canciones)</span>
            </p>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <NumberField label="Canciones" value={levels} min={1} onChange={setLevels} />
            <NumberField label="Fallos" value={maxFailures} min={1} onChange={setMaxFailures} />
            <NumberField label="Iniciales" value={initialCards} min={1} onChange={setInitialCards} />
          </div>
          <button
            disabled={busy}
            onClick={createGame}
            className="rounded-full bg-lime py-4 text-lg font-bold text-background transition hover:brightness-110 disabled:opacity-40"
          >
            {busy ? "Creando…" : "Empezar partida"}
          </button>
          {error && <p className="text-sm text-rose">{error}</p>}
        </section>
      )}
      {error && !selected && <p className="text-sm text-rose">{error}</p>}

      <section className="flex flex-col gap-3">
        <p className="text-xs tracking-[0.2em] text-muted">PARTIDAS</p>
        {loadingGames && <p className="text-sm text-muted">Cargando partidas…</p>}
        {!loadingGames && games.length === 0 && <p className="text-sm text-muted">Todavía no hay partidas.</p>}
        {games.map((g) => (
          <div
            key={g.id}
            className="flex items-center gap-2 rounded-2xl border border-line bg-card p-4 transition hover:border-violet/60"
          >
            <Link href={`/games/${g.id}`} className="flex min-w-0 flex-1 items-center justify-between gap-3">
              <span className="min-w-0">
                <span className="block truncate font-medium">{g.playlists?.name ?? "Playlist"}</span>
                <span
                  className={`mt-1 inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${difficultyChipClass(
                    difficultyOf(g.levels, g.initial_cards),
                  )}`}
                >
                  {difficultyOf(g.levels, g.initial_cards)}
                </span>
                <span className="ml-2 inline-block rounded-full bg-lime/15 px-2 py-0.5 text-xs font-semibold text-lime">
                  Aciertos: {g.hits}
                </span>
              </span>
              <span className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold ${statusClass(g)}`}>
                {statusLabel(g)} · {g.failures}/{g.max_failures}
              </span>
            </Link>
            <button
              type="button"
              onClick={() => setPendingDelete(g)}
              disabled={deletingId === g.id}
              aria-label="Eliminar partida"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-line text-muted transition hover:border-rose/60 hover:text-rose disabled:opacity-40"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
                <path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" />
              </svg>
            </button>
          </div>
        ))}
      </section>

      {pendingDelete && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          onClick={() => setPendingDelete(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-3xl border border-rose/50 bg-card p-6 text-center"
            style={{ animation: "resultPop 0.4s ease-out" }}
          >
            <p className="text-sm font-bold tracking-[0.3em] text-rose">ELIMINAR PARTIDA</p>
            <p className="mt-3 text-lg font-semibold">{pendingDelete.playlists?.name ?? "Playlist"}</p>
            <p className="mt-2 text-sm text-muted">Se borrará con todo su tablero. No se puede deshacer.</p>
            <div className="mt-6 flex flex-col gap-3">
              <button
                onClick={confirmDelete}
                className="rounded-full bg-rose py-3 font-semibold text-background"
              >
                Eliminar
              </button>
              <button
                onClick={() => setPendingDelete(null)}
                className="rounded-full border border-line py-3 text-muted"
              >
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}

function LoginErrorMessage() {
  const error = useSearchParams().get("error");
  if (error === "scopes") {
    return (
      <p className="text-sm text-rose">
        Spotify no concedió todos los permisos necesarios. Inicia sesión otra vez y acepta los permisos solicitados.
      </p>
    );
  }
  if (error) return <p className="text-sm text-rose">No se pudo iniciar sesión. Inténtalo de nuevo.</p>;
  return null;
}

function Hero() {
  return (
    <section className="flex flex-col items-center gap-5 text-center">
      <div className="relative h-40 w-40">
        <div className="absolute inset-0 rounded-full border border-violet/30" />
        <div
          className="absolute inset-3 animate-spin rounded-full"
          style={{ animationDuration: "12s", animationTimingFunction: "linear", background: DISC_BG }}
        />
        <div className="absolute left-1/2 top-1/2 flex h-14 w-14 -translate-x-1/2 -translate-y-1/2 flex-col items-center justify-center rounded-full bg-violet text-[8px] font-semibold tracking-widest">
          <span className="text-lg leading-none">♪</span>
          <span className="mt-0.5">MELOMANIA</span>
        </div>
      </div>
      <p className="flex items-center gap-2 text-xs font-semibold tracking-[0.25em] text-violet-soft">
        <span className="h-2 w-2 rounded-full bg-lime" /> DALE PLAY A TU INTUICIÓN
      </p>
      <h1 className="text-4xl font-black leading-[1.02] tracking-tight">
        Un hit. Un lugar.
        <span className="block text-lime">¿En qué año sonó?</span>
      </h1>
    </section>
  );
}

function Loader({ label }: { label: string }) {
  return (
    <div className="flex flex-col items-center gap-3 py-6 text-center">
      <div className="relative h-14 w-14">
        <div
          className="absolute inset-0 animate-spin rounded-full"
          style={{ animationDuration: "1.2s", animationTimingFunction: "linear", background: DISC_BG }}
        />
        <div className="absolute left-1/2 top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full bg-violet" />
      </div>
      <p className="text-sm text-muted">{label}</p>
    </div>
  );
}

function NumberField({
  label,
  value,
  min,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  onChange: (value: number) => void;
}) {
  return (
    <label className="flex flex-col items-center gap-1 rounded-xl border border-line bg-background p-2 text-center">
      <span className="text-[10px] tracking-widest text-muted uppercase">{label}</span>
      <input
        type="number"
        min={min}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full bg-transparent text-center text-xl font-bold text-lime outline-none"
      />
    </label>
  );
}
