import { NextResponse } from "next/server";

// Detrás de proxies (Vercel) request.url puede ser interna: el origen público sale de SPOTIFY_REDIRECT_URI.
export function redirectTo(path: string) {
  const origin = new URL(process.env.SPOTIFY_REDIRECT_URI!).origin;
  return NextResponse.redirect(new URL(path, origin));
}

export function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status });
}
