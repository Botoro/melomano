"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import QRCode from "qrcode";
import { cartillaBlob, CARTILLA_COLORS, drawCartilla } from "@/lib/cartilla";

export default function CartillaPage() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sessionRef = useRef<HTMLElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [joinUrl, setJoinUrl] = useState<string | null>(null);
  const [qr, setQr] = useState<string | null>(null);

  useEffect(() => {
    if (canvasRef.current) drawCartilla(canvasRef.current, CARTILLA_COLORS);
  }, []);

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

  async function compartir() {
    if (!canvasRef.current) return;
    setError(null);
    setBusy(true);
    try {
      const blob = await cartillaBlob(canvasRef.current);
      const file = new File([blob], "cartilla-melomania.png", { type: "image/png" });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: "Cartilla MeloMania" });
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
        {error && <p className="text-sm text-rose">{error}</p>}
      </section>

      <p className="text-center text-xs tracking-[0.2em] text-muted">CARTILLA PARA COMPARTIR</p>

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
      </div>
    </main>
  );
}

function download(blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "cartilla-melomania.png";
  a.click();
  URL.revokeObjectURL(url);
}
