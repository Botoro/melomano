import "server-only";

export const SPOTIFY_SCOPES = [
  "streaming",
  "user-read-email",
  "user-read-private",
  "user-read-playback-state",
  "user-modify-playback-state",
  "playlist-read-private",
];

function env(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`Falta la variable ${name}`);
  return value;
}

export function spotifyAuthorizeUrl(state: string, showDialog = false) {
  const params = new URLSearchParams({
    response_type: "code",
    client_id: env("SPOTIFY_CLIENT_ID"),
    scope: SPOTIFY_SCOPES.join(" "),
    redirect_uri: env("SPOTIFY_REDIRECT_URI"),
    state,
  });
  if (showDialog) params.set("show_dialog", "true");
  return `https://accounts.spotify.com/authorize?${params}`;
}

export type SpotifyTokenResponse = {
  access_token: string;
  token_type: string;
  expires_in: number;
  refresh_token?: string;
  scope: string;
};

export async function requestSpotifyToken(
  body: Record<string, string>,
): Promise<SpotifyTokenResponse> {
  const basic = Buffer.from(
    `${env("SPOTIFY_CLIENT_ID")}:${env("SPOTIFY_CLIENT_SECRET")}`,
  ).toString("base64");

  const res = await fetch("https://accounts.spotify.com/api/token", {
    method: "POST",
    headers: {
      Authorization: `Basic ${basic}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams(body),
    cache: "no-store",
  });

  if (!res.ok) {
    throw new Error(`Spotify rechazó el token (${res.status})`);
  }
  return res.json();
}
