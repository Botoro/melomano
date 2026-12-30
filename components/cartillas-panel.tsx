"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import QRCode from "qrcode";
import { drawCartilla, randomCardColors } from "@/lib/cartilla";
import { cartillasPdf } from "@/lib/cartilla-pdf";

export function CartillasPanel() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sessionRef = useRef<HTMLElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [quantity, setQuantity] = useState(10);
  const [progress, setProgress] = useState<string | null>(null);
  const [joinUrl, setJoinUrl] = useState<string | null>(null);
  const [qr, setQr] = useState<string | null>(null);

  useEffect(() => {
    if (!joinUrl) return;
    let cancelled = false;
    QRCode.toDataURL(joinUrl, { width: 320, margin: 1, color: { dark: "#0a0a14", light: "#ffffff" } })
      .then((url) => {
        if (cancelled) return;
        setQr(url);
        sessionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      })
      .catch((e) => {
        if (!cancelled) setError((e as Error).message);
      });
    return () => {
      cancelled = true;
    };
  }, [joinUrl]);

  function createSession() {
    setError(null);
    setQr(null);
    const id = Math.random().toString(36).slice(2, 10);
    setJoinUrl(`${window.location.origin}/cartilla/jugar?s=${id}`);
  }

  async function crearPdf() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const count = quantity;
    if (!Number.isInteger(count) || count < 1 || count > 50) {
      setError("Elige entre 1 y 50 cartillas.");
      return;
    }

    setError(null);
    setBusy(true);
    setProgress(null);
    try {
      const cards: Uint8Array[] = [];
      const usedCards = new Set<string>();
      let attempts = 0;
      while (cards.length < count) {
        const colors = randomCardColors();
        const signature = colors.join("|");
        if (usedCards.has(signature)) {
          attempts++;
          if (attempts > count * 10) throw new Error("No se pudieron generar cartillas distintas.");
          continue;
        }
        usedCards.add(signature);
        drawCartilla(canvas, colors);
        const jpeg = await canvasJpeg(canvas);
        cards.push(new Uint8Array(await jpeg.arrayBuffer()));
        setProgress(`Preparando cartilla ${cards.length} de ${count}…`);
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      }

      const pdf = cartillasPdf(cards);
      download(pdf, `cartillas-melomania-${count}.pdf`);
      setProgress(`PDF listo: ${count} cartilla${count === 1 ? "" : "s"}.`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function updateQuantity(value: string) {
    const parsed = Number(value);
    setQuantity(Number.isFinite(parsed) ? parsed : 1);
  }

  return (
    <div className="flex flex-col gap-6">
      <section
        ref={sessionRef}
        className="flex scroll-mt-4 flex-col items-center gap-4 rounded-3xl border border-violet/60 bg-card p-5 text-center"
      >
        <div>
          <p className="text-xs tracking-[0.2em] text-muted">SESIÓN DE GRUPO</p>
          <p className="mt-1 text-sm text-muted">Cada participante escanea el QR y recibe su propia cartilla.</p>
        </div>
        {qr && <Image src={qr} alt="QR para unirse" width={256} height={256} unoptimized className="rounded-2xl bg-white p-2" />}
        {joinUrl && <p className="break-all text-xs text-muted">{joinUrl}</p>}
        <button
          type="button"
          onClick={createSession}
          className="w-full rounded-full bg-violet py-3 font-semibold text-foreground transition hover:brightness-110"
        >
          {joinUrl ? "Nueva sesión" : "Crear sesión y QR"}
        </button>
      </section>

      <p className="text-center text-xs tracking-[0.2em] text-muted">CARTILLAS PARA IMPRIMIR</p>

      <canvas ref={canvasRef} className="hidden" aria-hidden />
      <section className="flex flex-col gap-4 rounded-3xl border border-line bg-card p-5">
        <div>
          <p className="font-semibold">Cartillas para imprimir</p>
          <p className="mt-1 text-sm text-muted">
            Todas tendrán combinaciones distintas; el PDF las acomoda de a dos por página horizontal.
          </p>
        </div>
        <label className="flex flex-col gap-2 text-sm text-muted">
          Cantidad de cartillas (1–50)
          <input
            type="number"
            min={1}
            max={50}
            step={1}
            value={quantity}
            disabled={busy}
            onChange={(event) => updateQuantity(event.target.value)}
            className="rounded-xl border border-line bg-background px-3 py-3 text-foreground"
          />
        </label>
        <button
          type="button"
          onClick={crearPdf}
          disabled={busy}
          className="rounded-full bg-lime py-4 text-lg font-bold text-background transition hover:brightness-110 disabled:opacity-40"
        >
          {busy ? "Creando PDF…" : "Crear cartillas para imprimir"}
        </button>
        {progress && <p className="text-center text-sm text-muted">{progress}</p>}
        {error && <p className="text-sm text-rose">{error}</p>}
      </section>
    </div>
  );
}

function canvasJpeg(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("No se pudo dibujar la cartilla."))),
      "image/jpeg",
      0.9,
    );
  });
}

function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}
