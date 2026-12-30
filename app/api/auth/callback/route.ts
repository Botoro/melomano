import { type NextRequest } from "next/server";
import { getDb } from "@/lib/db";
import { requestSpotifyToken, SPOTIFY_SCOPES } from "@/lib/spotify/auth";
import { spotifyApi } from "@/lib/spotify/api";
import {
  clearSession,
  readAndClearLoginReturnTo,
  readAndClearState,
  saveSession,
} from "@/lib/session";
import { redirectTo } from "@/lib/http";

type SpotifyMe = { id: string; display_name?: string; email?: string };

export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code");
  const state = request.nextUrl.searchParams.get("state");
  const expectedState = await readAndClearState();
  const returnTo = await readAndClearLoginReturnTo();

  if (!code || !state || state !== expectedState) {
    return redirectTo(withLoginError(returnTo, "login"));
  }

  try {
    const tokens = await requestSpotifyToken({
      grant_type: "authorization_code",
      code,
      redirect_uri: process.env.SPOTIFY_REDIRECT_URI!,
    });
    const grantedScopes = new Set(tokens.scope.split(/\s+/).filter(Boolean));
    const missingScopes = SPOTIFY_SCOPES.filter((scope) => !grantedScopes.has(scope));
    if (missingScopes.length > 0) {
      await clearSession();
      return redirectTo(withLoginError(returnTo, "scopes"));
    }

    const me = await spotifyApi<SpotifyMe>(tokens.access_token, "/me");
    const profileId = await findOrCreateProfile(me);
    await saveSession(profileId, tokens);
    return redirectTo(returnTo);
  } catch (error) {
    console.error("Error en el login de Spotify", error);
    return redirectTo(withLoginError(returnTo, "login"));
  }
}

function withLoginError(returnTo: string, error: "login" | "scopes") {
  const separator = returnTo.includes("?") ? "&" : "?";
  return `${returnTo}${separator}error=${error}`;
}

async function findOrCreateProfile(me: SpotifyMe): Promise<string> {
  const db = getDb();
  const displayName = me.display_name ?? me.id;

  const { data: existing, error: findError } = await db
    .from("profiles")
    .select("id")
    .eq("spotify_id", me.id)
    .maybeSingle();
  if (findError) throw findError;

  if (existing) {
    await db.from("profiles").update({ display_name: displayName }).eq("id", existing.id);
    return existing.id;
  }

  // profiles.id referencia auth.users: se crea el usuario de Auth y luego su perfil.
  const { data: authUser, error: authError } = await db.auth.admin.createUser({
    email: me.email ?? `${me.id}@spotify.local`,
    email_confirm: true,
  });
  if (authError) throw authError;

  const { error: insertError } = await db.from("profiles").insert({
    id: authUser.user.id,
    spotify_id: me.id,
    display_name: displayName,
  });
  if (insertError) throw insertError;

  return authUser.user.id;
}
