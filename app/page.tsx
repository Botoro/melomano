"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ComoSeJuegaModal } from "@/components/como-se-juega";

const DISC_BG =
  "conic-gradient(from 0deg, transparent 0deg, rgba(255,255,255,0.14) 35deg, transparent 80deg, transparent 180deg, rgba(255,255,255,0.08) 215deg, transparent 260deg), repeating-radial-gradient(circle at center, #15151f 0 2px, #0b0b12 3px 4px)";

export default function Home() {
  const [loggedIn, setLoggedIn] = useState<boolean | null>(null);
  const [spotifyLoginVisible, setSpotifyLoginVisible] = useState(false);
  const [comoJugarOpen, setComoJugarOpen] = useState(false);
  const discClickCount = useRef(0);

  useEffect(() => {
    fetch("/api/me")
      .then((response) => setLoggedIn(response.ok))
      .catch(() => setLoggedIn(false));
  }, []);

  function revealSpotifyLogin() {
    discClickCount.current += 1;
    if (discClickCount.current >= 4) setSpotifyLoginVisible(true);
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col items-center justify-center gap-8 px-6 text-center">
      <section className="flex flex-col items-center gap-5">
        <button
          type="button"
          onClick={revealSpotifyLogin}
          aria-label="Disco MeloMania"
          className="relative h-40 w-40 rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-violet"
          style={{ cursor: "default" }}
        >
          <div className="absolute inset-0 rounded-full border border-violet/30" />
          <div
            className="absolute inset-3 animate-spin rounded-full"
            style={{
              animationDuration: "12s",
              animationTimingFunction: "linear",
              background: DISC_BG,
            }}
          />
          <div className="absolute left-1/2 top-1/2 flex h-14 w-14 -translate-x-1/2 -translate-y-1/2 flex-col items-center justify-center rounded-full bg-violet text-[8px] font-semibold tracking-widest">
            <span className="text-lg leading-none">♪</span>
            <span className="mt-0.5">MELOMANIA</span>
          </div>
        </button>
        <p className="flex items-center gap-2 text-xs font-semibold tracking-[0.25em] text-violet-soft">
          <span className="h-2 w-2 rounded-full bg-lime" /> DALE PLAY A TU INTUICIÓN
        </p>
        <h1 className="text-4xl font-black leading-[1.02] tracking-tight">
          Un hit. Un lugar.
          <span className="block text-lime">¿En qué año sonó?</span>
        </h1>
      </section>

      <button
        type="button"
        onClick={() => setComoJugarOpen(true)}
        className="rounded-full border border-line bg-card px-5 py-2 text-sm font-semibold text-foreground transition hover:border-violet/60"
      >
        ¿Cómo se juega?
      </button>

      <ComoSeJuegaModal open={comoJugarOpen} onClose={() => setComoJugarOpen(false)} />

      <Suspense fallback={null}>
        <LoginErrorMessage />
      </Suspense>

      {loggedIn === null ? (
        <p className="text-sm text-muted">Verificando sesión…</p>
      ) : loggedIn ? (
        <>
          <p className="text-sm tracking-[0.2em] text-muted">¿CÓMO QUIEREN JUGAR EN GRUPO?</p>
          <div className="flex w-full flex-col gap-3">
            {spotifyLoginVisible && (
              <Link
                href="/grupo?modo=spotify"
                className="w-full rounded-full bg-lime py-4 text-lg font-bold text-background transition hover:brightness-110"
              >
                Iniciar con Spotify
              </Link>
            )}
            <Link
              href="/grupo?modo=invitado"
              className="w-full rounded-full border border-line bg-card py-4 text-lg font-bold text-foreground transition hover:brightness-110"
            >
              Iniciar como invitado
            </Link>
            <Link
              href="/cartilla"
              className="w-full rounded-full border border-line bg-card py-4 text-lg font-bold text-foreground transition hover:brightness-110"
            >
              Cartones para WhatsApp
            </Link>
          </div>
          <a href="/api/auth/logout" className="text-sm text-muted underline-offset-4 hover:underline">
            Salir
          </a>
        </>
      ) : (
        <section className="flex w-full flex-col gap-3">
          <p className="text-sm tracking-[0.2em] text-muted">JUEGA EN GRUPO</p>
          {spotifyLoginVisible && (
            <a
              href="/api/auth/login?returnTo=%2Fgrupo%3Fmodo%3Dspotify"
              className="w-full rounded-full bg-lime py-4 text-lg font-bold text-background transition hover:brightness-110"
            >
              Iniciar con Spotify
            </a>
          )}
          <Link
            href="/grupo?modo=invitado"
            className="w-full rounded-full border border-line bg-card py-4 text-lg font-bold text-foreground transition hover:brightness-110"
          >
            Iniciar como invitado
          </Link>
        </section>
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
