import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { spotifyAuthorizeUrl } from "@/lib/spotify/auth";
import { startLogin } from "@/lib/session";

export async function GET(request: Request) {
  const state = randomBytes(16).toString("hex");
  const url = new URL(request.url);
  const requestedReturnTo = url.searchParams.get("returnTo");
  const returnTo =
    requestedReturnTo === "/solitario" ||
    requestedReturnTo === "/grupo" ||
    requestedReturnTo === "/grupo?modo=spotify"
      ? requestedReturnTo
      : "/";
  await startLogin(state, returnTo);
  const showDialog = url.searchParams.get("reauthorize") === "1";
  return NextResponse.redirect(spotifyAuthorizeUrl(state, showDialog));
}
