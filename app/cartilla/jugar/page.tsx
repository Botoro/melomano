"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { CARTILLA_SIZE, randomCardColors } from "@/lib/cartilla";

type Card = { colors: string[]; marks: boolean[]; answer: string };

const CELLS = CARTILLA_SIZE * CARTILLA_SIZE;

function storageKey(sessionId: string) {
  return `cartilla:${sessionId}`;
}

function completeLines(marks: boolean[]): number {
  const n = CARTILLA_SIZE;
  const at = (row: number, col: number) => marks[row * n + col];
  const lines: boolean[][] = [];
  for (let r = 0; r < n; r++) {
    lines.push(Array.from({ length: n }, (_, c) => at(r, c)));
  }
  for (let c = 0; c < n; c++) {
    lines.push(Array.from({ length: n }, (_, r) => at(r, c)));
  }
  lines.push(Array.from({ length: n }, (_, i) => at(i, i)));
  lines.push(Array.from({ length: n }, (_, i) => at(i, n - 1 - i)));
  return lines.filter((line) => line.every(Boolean)).length;
}

function freshCard(): Card {
  return { colors: randomCardColors(), marks: Array(CELLS).fill(false), answer: "" };
}

function loadCard(sessionId: string): Card {
  try {
    const raw = sessionStorage.getItem(storageKey(sessionId));
    if (raw) return JSON.parse(raw) as Card;
  } catch {
    return freshCard();
  }
  return freshCard();
}

export default function JugarPage() {
  return (
    <Suspense fallback={<Shell><p className="text-center text-muted">Cargando…</p></Shell>}>
      <Entry />
    </Suspense>
  );
}

function Entry() {
  const sessionId = useSearchParams().get("s");
  if (!sessionId) {
    return (
      <Shell>
        <p className="text-center text-muted">Escanea el QR del anfitrión para recibir tu cartilla.</p>
      </Shell>
    );
  }
  return <CardView key={sessionId} sessionId={sessionId} />;
}

function CardView({ sessionId }: { sessionId: string }) {
  const router = useRouter();
  const [card, setCard] = useState<Card>(() => loadCard(sessionId));
  const dirty = card.marks.some(Boolean) || card.answer.trim() !== "";
  const [celebrating, setCelebrating] = useState(false);

  useEffect(() => {
    sessionStorage.setItem(storageKey(sessionId), JSON.stringify(card));
  }, [card, sessionId]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  function reroll() {
    setCard((c) => ({ ...c, colors: randomCardColors() }));
  }

  function limpiar() {
    if (!window.confirm("Se borrarán todas tus marcas. ¿Limpiar la cartilla?")) return;
    setCard((c) => ({ ...c, marks: Array(CELLS).fill(false) }));
  }

  function toggle(index: number) {
    const marks = card.marks.map((m, i) => (i === index ? !m : m));
    if (completeLines(marks) > completeLines(card.marks)) setCelebrating(true);
    setCard({ ...card, marks });
  }

  function leave() {
    if (dirty && !window.confirm("Si sales se perderán tus marcas y tu respuesta. ¿Seguro que quieres salir?")) return;
    sessionStorage.removeItem(storageKey(sessionId));
    router.push("/");
  }

  return (
    <Shell>
      <header className="flex items-center justify-between">
        <span className="text-xs tracking-[0.2em] text-muted">MI CARTILLA</span>
        <button
          type="button"
          onClick={leave}
          className="rounded-full border border-line px-4 py-2 text-sm text-muted transition hover:text-foreground"
        >
          Salir
        </button>
      </header>

      <div className="flex flex-col gap-4 rounded-3xl border border-line bg-[#15151f] p-4">
        <div className="grid grid-cols-5 gap-2">
          {card.colors.map((color, i) => (
            <button
              key={i}
              type="button"
              aria-pressed={card.marks[i]}
              onClick={() => toggle(i)}
              className="relative aspect-square rounded-xl transition active:scale-95"
              style={{ background: color }}
            >
              {card.marks[i] && (
                <svg viewBox="0 0 24 24" className="absolute inset-0 m-auto h-3/5 w-3/5" fill="none" stroke="#0a0a14" strokeWidth="3.5" strokeLinecap="round" aria-hidden>
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              )}
            </button>
          ))}
        </div>

        <p className="text-center text-3xl font-black tracking-wide text-[#ff5c8a]">MELOMANIA</p>

        <div className="flex flex-col gap-2 rounded-2xl bg-[#f2f2f7] p-4">
          <label htmlFor="respuesta" className="text-xs font-semibold tracking-[0.2em] text-[#0a0a14]/60">
            RESPUESTA
          </label>
          <input
            id="respuesta"
            value={card.answer}
            onChange={(e) => setCard((c) => ({ ...c, answer: e.target.value }))}
            maxLength={30}
            placeholder="Escribe aquí"
            autoComplete="off"
            className="w-full bg-transparent py-6 text-center text-4xl font-black text-[#0a0a14] outline-none placeholder:text-[#0a0a14]/30 sm:text-5xl"
          />
        </div>
      </div>

      {!card.marks.some(Boolean) ? (
        <button
          type="button"
          onClick={reroll}
          className="rounded-full border border-violet/60 py-3 font-semibold text-foreground transition hover:bg-violet/20"
        >
          Nueva cartilla
        </button>
      ) : (
        <button
          type="button"
          onClick={limpiar}
          className="rounded-full border border-line py-3 font-semibold text-muted transition hover:text-foreground"
        >
          Limpiar cartilla
        </button>
      )}
      <button
        type="button"
        onClick={() => setCard((c) => ({ ...c, answer: "" }))}
        className="rounded-full border border-violet/60 py-3 font-semibold text-foreground transition hover:bg-violet/20"
      >
        Nueva ronda
      </button>
      {celebrating && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          onClick={() => setCelebrating(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-3xl border border-lime/60 bg-card p-6 text-center"
            style={{ animation: "resultPop 0.5s ease-out" }}
          >
            <p className="text-sm font-bold tracking-[0.3em] text-lime">¡LÍNEA COMPLETA!</p>
            <h3 className="mt-3 text-3xl font-black">¡GANASTE!!</h3>
            <p className="mt-2 text-lg font-bold text-amber">ERES UN MELOMANIATICO</p>
            <button
              type="button"
              onClick={() => setCelebrating(false)}
              className="mt-6 w-full rounded-full bg-lime py-3 font-semibold text-background"
            >
              Seguir jugando
            </button>
          </div>
        </div>
      )}
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return <main className="mx-auto flex w-full max-w-md flex-col gap-6 px-4 pb-16 pt-4">{children}</main>;
}
