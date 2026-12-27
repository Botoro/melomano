import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { spotifyAuthorizeUrl } from "@/lib/spotify/auth";
import { startLogin } from "@/lib/session";

export async function GET() {
  const state = randomBytes(16).toString("hex");
  await startLogin(state);
  return NextResponse.redirect(spotifyAuthorizeUrl(state));
}
