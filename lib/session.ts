import "server-only";
import { cookies } from "next/headers";
import { requestSpotifyToken, type SpotifyTokenResponse } from "@/lib/spotify/auth";

const NAMES = {
  profile: "melomania_profile",
  access: "sp_access",
  refresh: "sp_refresh",
  expires: "sp_expires",
  state: "sp_state",
  returnTo: "sp_return_to",
};

const ONE_YEAR = 60 * 60 * 24 * 365;

const baseOptions = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/",
};

export async function getProfileId(): Promise<string | null> {
  return (await cookies()).get(NAMES.profile)?.value ?? null;
}

export async function startLogin(state: string, returnTo = "/") {
  const jar = await cookies();
  jar.set(NAMES.state, state, { ...baseOptions, maxAge: 600 });
  const safeReturnTo =
    returnTo === "/solitario" || returnTo === "/grupo" || returnTo === "/grupo?modo=spotify"
      ? returnTo
      : "/";
  jar.set(NAMES.returnTo, safeReturnTo, {
    ...baseOptions,
    maxAge: 600,
  });
}

export async function readAndClearState(): Promise<string | null> {
  const jar = await cookies();
  const state = jar.get(NAMES.state)?.value ?? null;
  jar.delete(NAMES.state);
  return state;
}

export async function readAndClearLoginReturnTo(): Promise<string> {
  const jar = await cookies();
  const returnTo = jar.get(NAMES.returnTo)?.value;
  jar.delete(NAMES.returnTo);
  return returnTo === "/solitario" || returnTo === "/grupo" || returnTo === "/grupo?modo=spotify"
    ? returnTo
    : "/";
}

export async function saveSession(profileId: string, tokens: SpotifyTokenResponse) {
  const jar = await cookies();
  jar.set(NAMES.profile, profileId, { ...baseOptions, maxAge: ONE_YEAR });
  jar.set(NAMES.refresh, tokens.refresh_token ?? "", { ...baseOptions, maxAge: ONE_YEAR });
  storeAccess(jar, tokens.access_token, tokens.expires_in);
}

function storeAccess(
  jar: Awaited<ReturnType<typeof cookies>>,
  accessToken: string,
  expiresIn: number,
) {
  const expiresAt = Date.now() + expiresIn * 1000;
  jar.set(NAMES.access, accessToken, { ...baseOptions, maxAge: expiresIn });
  jar.set(NAMES.expires, String(expiresAt), { ...baseOptions, maxAge: ONE_YEAR });
}

// Solo puede llamarse desde Route Handlers o Server Actions (puede escribir cookies).
export async function getAccessToken(): Promise<string | null> {
  const jar = await cookies();
  const access = jar.get(NAMES.access)?.value;
  const expiresAt = Number(jar.get(NAMES.expires)?.value ?? 0);
  if (access && Date.now() < expiresAt - 60_000) return access;

  const refresh = jar.get(NAMES.refresh)?.value;
  if (!refresh) return null;

  const tokens = await requestSpotifyToken({
    grant_type: "refresh_token",
    refresh_token: refresh,
  });
  if (tokens.refresh_token) {
    jar.set(NAMES.refresh, tokens.refresh_token, { ...baseOptions, maxAge: ONE_YEAR });
  }
  storeAccess(jar, tokens.access_token, tokens.expires_in);
  return tokens.access_token;
}

export async function clearSession() {
  const jar = await cookies();
  for (const name of Object.values(NAMES)) jar.delete(name);
}
