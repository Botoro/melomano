"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { cartillaBlob, CARTILLA_COLORS, drawCartilla } from "@/lib/cartilla";

export default function CartillaPage() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (canvasRef.current) drawCartilla(canvasRef.current, CARTILLA_COLORS);
  }, []);

  async function compartir() {
    if (!canvasRef.current) return;
    setError(null);
    setBusy(true);
    try {
      const blob = await cartillaBlob(canvasRef.current);
      const file = new File([blob], "cartilla-hitster.png", { type: "image/png" });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: "Cartilla Hitster" });
      } else {
        download(blob);
      }
    } catch (e) {
      if ((e as Error).name !== "AbortError") setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function descargar() {
    if (!canvasRef.current) return;
    setError(null);
    try {
      download(await cartillaBlob(canvasRef.current));
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <main className="mx-auto flex w-full max-w-md flex-col gap-6 px-4 pb-16 pt-4">
      <header className="flex items-center justify-between">
        <Link
          href="/"
          className="inline-flex items-center gap-2 rounded-full border border-line bg-card px-4 py-2 text-sm font-medium text-foreground transition hover:border-violet/60"
        >
          Inicio
        </Link>
        <span className="text-xs tracking-[0.2em] text-muted">CARTILLAS</span>
      </header>

      <canvas
        ref={canvasRef}
        className="mx-auto h-auto w-full max-w-sm rounded-3xl border border-line"
        aria-label="Cartilla generada"
      />

      <div className="flex flex-col gap-3">
        <button
          type="button"
          onClick={compartir}
          disabled={busy}
          className="rounded-full bg-lime py-4 text-lg font-bold text-background transition hover:brightness-110 disabled:opacity-40"
        >
          Compartir por WhatsApp
        </button>
        <button
          type="button"
          onClick={descargar}
          className="rounded-full border border-line py-3 font-semibold text-muted transition hover:text-foreground"
        >
          Descargar PNG
        </button>
        {error && <p className="text-center text-sm text-rose">{error}</p>}
      </div>
    </main>
  );
}

function download(blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "cartilla-hitster.png";
  a.click();
  URL.revokeObjectURL(url);
}
