"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type PlayerStatus = "loading" | "disconnected" | "connecting" | "ready" | "error";
type PlayerEvent = { device_id?: string; message?: string };

type SpotifyPlayer = {
  connect(): Promise<boolean>;
  disconnect(): void;
  pause(): Promise<void>;
  resume(): Promise<void>;
  addListener(event: string, cb: (arg: PlayerEvent) => void): boolean;
};

type SpotifyWindow = Window & {
  Spotify?: {
    Player: new (options: {
      name: string;
      getOAuthToken: (cb: (token: string) => void) => void;
      volume?: number;
    }) => SpotifyPlayer;
  };
  onSpotifyWebPlaybackSDKReady?: () => void;
};

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitForDeviceId(getDeviceId: () => string | null, getError: () => string | null) {
  const deadline = Date.now() + 12_000;
  while (Date.now() < deadline) {
    const deviceId = getDeviceId();
    if (deviceId) return deviceId;
    const error = getError();
    if (error) throw new Error(error);
    await delay(150);
  }
  throw new Error("Spotify no confirmó el dispositivo. Comprueba la conexión e inténtalo de nuevo.");
}

function messageFrom(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

async function getSpotifyAccessToken() {
  const res = await fetch("/api/spotify/token", { cache: "no-store" });
  const data = (await res.json().catch(() => null)) as
    | { accessToken?: unknown; error?: string }
    | null;
  if (!res.ok || typeof data?.accessToken !== "string") {
    throw new Error(data?.error ?? "La sesión de Spotify caducó. Vuelve a conectar tu cuenta.");
  }
  return data.accessToken;
}

async function spotifyError(res: Response, action: string) {
  const body = await res.text().catch(() => "");
  let detail = "";
  try {
    const parsed: unknown = JSON.parse(body);
    if (parsed && typeof parsed === "object" && "error" in parsed) {
      const error = parsed.error;
      if (typeof error === "string") detail = error;
      else if (error && typeof error === "object" && "message" in error && typeof error.message === "string") {
        detail = error.message;
      }
    }
  } catch {
    detail = body;
  }

  if (res.status === 401) return "La sesión de Spotify caducó. Vuelve a conectar tu cuenta.";
  if (res.status === 403) {
    return "Spotify rechazó la reproducción. Comprueba que tu cuenta tenga Premium y permisos de reproducción.";
  }
  if (res.status === 404) {
    return "Spotify no reconoce el reproductor web. Pulsa «Reconectar» e inténtalo otra vez.";
  }
  if (res.status === 429) return "Spotify está limitando las solicitudes. Espera unos segundos e inténtalo otra vez.";

  const suffix = detail ? `: ${detail.slice(0, 160)}` : ` (${res.status})`;
  return `${action}${suffix}`;
}

export function useSpotifyPlayer(enabled = true) {
  const playerRef = useRef<SpotifyPlayer | null>(null);
  const deviceIdRef = useRef<string | null>(null);
  const transferredDeviceIdRef = useRef<string | null>(null);
  const connectPromiseRef = useRef<Promise<string> | null>(null);
  const playerErrorRef = useRef<string | null>(null);
  const invalidScopesRef = useRef(false);
  const [status, setStatus] = useState<PlayerStatus>("loading");
  const [playerError, setPlayerError] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled) return;

    const win = window as SpotifyWindow;
    let disposed = false;

    function setError(message: string) {
      playerErrorRef.current = message;
      if (!disposed) {
        setPlayerError(message);
        setStatus("error");
      }
    }

    function onSdkReady() {
      if (disposed || !win.Spotify) return;

      const player = new win.Spotify.Player({
        name: "MeloMania Grupo",
        volume: 0.8,
        getOAuthToken: (cb) => {
          void (async () => {
            try {
              const res = await fetch("/api/spotify/token", { cache: "no-store" });
              const data = (await res.json().catch(() => null)) as
                | { accessToken?: unknown; error?: string }
                | null;
              if (!res.ok || typeof data?.accessToken !== "string") {
                throw new Error(data?.error ?? "No se pudo obtener el token de Spotify.");
              }
              cb(data.accessToken);
            } catch (error) {
              setError(messageFrom(error, "No se pudo autenticar el reproductor de Spotify."));
            }
          })();
        },
      });

      player.addListener("ready", ({ device_id }) => {
        if (disposed || !device_id) return;
        deviceIdRef.current = device_id;
        if (transferredDeviceIdRef.current !== device_id) {
          transferredDeviceIdRef.current = null;
        }
        if (invalidScopesRef.current) return;
        playerErrorRef.current = null;
        setPlayerError(null);
        setStatus("ready");
      });

      player.addListener("not_ready", ({ device_id }) => {
        if (device_id && deviceIdRef.current && device_id !== deviceIdRef.current) return;
        deviceIdRef.current = null;
        transferredDeviceIdRef.current = null;
        if (!disposed) setStatus("disconnected");
      });

      for (const event of ["initialization_error", "authentication_error", "account_error", "playback_error"]) {
        player.addListener(event, (payload: PlayerEvent) => {
          const fallback =
            event === "account_error"
              ? "Esta cuenta de Spotify no puede usar el reproductor web."
              : "Spotify no pudo iniciar el reproductor.";
          const message = payload.message || fallback;
          if (event === "authentication_error" && message.toLowerCase().includes("invalid token scopes")) {
            invalidScopesRef.current = true;
          }
          setError(message);
        });
      }

      playerRef.current = player;
      setStatus("connecting");
      const pending = (async () => {
        const connected = await player.connect();
        if (!connected && !deviceIdRef.current) {
          throw new Error("Spotify no pudo conectar el reproductor web.");
        }
        return waitForDeviceId(() => deviceIdRef.current, () => playerErrorRef.current);
      })();
      connectPromiseRef.current = pending;
      void pending
        .catch((error) => {
          setError(messageFrom(error, "No se pudo conectar el reproductor de Spotify."));
        })
        .finally(() => {
          if (connectPromiseRef.current === pending) connectPromiseRef.current = null;
        });
    }

    win.onSpotifyWebPlaybackSDKReady = onSdkReady;
    if (win.Spotify) {
      onSdkReady();
    } else {
      let script = document.getElementById("spotify-sdk") as HTMLScriptElement | null;
      if (!script) {
        script = document.createElement("script");
        script.id = "spotify-sdk";
        script.src = "https://sdk.scdn.co/spotify-player.js";
        script.async = true;
        script.onerror = () => setError("No se pudo cargar el reproductor de Spotify. Recarga la página.");
        document.body.appendChild(script);
      } else {
        script.addEventListener(
          "error",
          () => setError("No se pudo cargar el reproductor de Spotify. Recarga la página."),
          { once: true },
        );
      }
    }

    return () => {
      disposed = true;
      if (win.onSpotifyWebPlaybackSDKReady === onSdkReady) {
        delete win.onSpotifyWebPlaybackSDKReady;
      }
      playerRef.current?.disconnect();
      playerRef.current = null;
      deviceIdRef.current = null;
      transferredDeviceIdRef.current = null;
      connectPromiseRef.current = null;
    };
  }, [enabled]);

  // Debe llamarse desde un toque del usuario: Safari/iOS no reproduce audio sin gesto.
  const ensureDevice = useCallback(async (): Promise<string> => {
    if (deviceIdRef.current) return deviceIdRef.current;
    if (connectPromiseRef.current) return connectPromiseRef.current;

    const player = playerRef.current;
    if (!player) {
      throw new Error(
        playerErrorRef.current ?? "El reproductor de Spotify todavía se está preparando. Inténtalo de nuevo.",
      );
    }

    const pending = (async () => {
      invalidScopesRef.current = false;
      playerErrorRef.current = null;
      setPlayerError(null);
      setStatus("connecting");

      const connected = await player.connect();
      if (!connected && !deviceIdRef.current) {
        throw new Error("Spotify no pudo conectar el reproductor web.");
      }

      return waitForDeviceId(() => deviceIdRef.current, () => playerErrorRef.current);
    })();

    connectPromiseRef.current = pending;
    try {
      return await pending;
    } catch (error) {
      const message = messageFrom(error, "No se pudo conectar el reproductor de Spotify.");
      playerErrorRef.current = message;
      setPlayerError(message);
      setStatus("error");
      throw new Error(message);
    } finally {
      if (connectPromiseRef.current === pending) connectPromiseRef.current = null;
    }
  }, []);

  const reconnectDevice = useCallback(async () => {
    const player = playerRef.current;
    if (!player) {
      throw new Error(playerErrorRef.current ?? "El reproductor de Spotify todavía no está disponible.");
    }

    if (connectPromiseRef.current) await connectPromiseRef.current.catch(() => undefined);
    player.disconnect();
    deviceIdRef.current = null;
    transferredDeviceIdRef.current = null;
    connectPromiseRef.current = null;
    invalidScopesRef.current = false;
    playerErrorRef.current = null;
    setPlayerError(null);
    setStatus("connecting");
    await delay(350);
    return ensureDevice();
  }, [ensureDevice]);

  const transferToDevice = useCallback(
    async (accessToken: string) => {
      const headers = {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      };
      const retryDelays = [500, 1_000];
      let lastResponse: Response | null = null;

      setStatus("connecting");
      try {
        const currentDeviceId = await ensureDevice();
        if (transferredDeviceIdRef.current === currentDeviceId) {
          setStatus("ready");
          return currentDeviceId;
        }

        for (let attempt = 0; attempt <= retryDelays.length; attempt++) {
          const deviceId = await ensureDevice();
          const response = await fetch("https://api.spotify.com/v1/me/player", {
            method: "PUT",
            headers,
            body: JSON.stringify({ device_ids: [deviceId], play: false }),
          });

          if (response.ok || response.status === 204) {
            transferredDeviceIdRef.current = deviceId;
            setPlayerError(null);
            setStatus("ready");
            return deviceId;
          }
          if (response.status !== 404) {
            throw new Error(await spotifyError(response, "No se pudo activar el reproductor de Spotify"));
          }

          lastResponse = response;
          if (attempt === 0) {
            await reconnectDevice();
          } else if (attempt < retryDelays.length) {
            await delay(retryDelays[attempt]);
          }
        }

        throw new Error(
          lastResponse
            ? await spotifyError(lastResponse, "No se pudo activar el reproductor de Spotify")
            : "Spotify no respondió al activar el reproductor.",
        );
      } catch (error) {
        const message = messageFrom(error, "No se pudo activar el reproductor de Spotify.");
        setPlayerError(message);
        setStatus("error");
        throw new Error(message);
      }
    },
    [ensureDevice, reconnectDevice],
  );

  const preparePlayback = useCallback(async () => {
    const deviceId = await ensureDevice();
    if (transferredDeviceIdRef.current === deviceId) return;
    const accessToken = await getSpotifyAccessToken();
    await transferToDevice(accessToken);
  }, [ensureDevice, transferToDevice]);

  const reconnect = useCallback(async () => {
    await reconnectDevice();
    const accessToken = await getSpotifyAccessToken();
    await transferToDevice(accessToken);
  }, [reconnectDevice, transferToDevice]);

  const play = useCallback(
    async (spotifyTrackId: string, startMs: number) => {
      const accessToken = await getSpotifyAccessToken();
      const headers = {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      };

      for (let attempt = 0; attempt < 2; attempt++) {
        const activeDeviceId = await ensureDevice();
        const response = await fetch(
          `https://api.spotify.com/v1/me/player/play?device_id=${encodeURIComponent(activeDeviceId)}`,
          {
            method: "PUT",
            headers,
            body: JSON.stringify({
              uris: [`spotify:track:${spotifyTrackId}`],
              position_ms: startMs,
            }),
          },
        );

        if (response.status === 404 && attempt === 0) {
          await reconnectDevice();
          await transferToDevice(accessToken);
          continue;
        }
        if (!response.ok && response.status !== 204) {
          throw new Error(await spotifyError(response, "No se pudo reproducir la canción"));
        }
        return;
      }

      throw new Error("Spotify sigue sin reconocer el reproductor web. Pulsa «Reconectar» e inténtalo otra vez.");
    },
    [ensureDevice, reconnectDevice, transferToDevice],
  );

  const pause = useCallback(async () => {
    const deviceId = deviceIdRef.current;
    if (deviceId) {
      const tokenRes = await fetch("/api/spotify/token", { cache: "no-store" });
      if (tokenRes.ok) {
        const { accessToken } = (await tokenRes.json()) as { accessToken: string };
        const res = await fetch(
          `https://api.spotify.com/v1/me/player/pause?device_id=${encodeURIComponent(deviceId)}`,
          {
            method: "PUT",
            headers: { Authorization: `Bearer ${accessToken}` },
          },
        );
        if (res.ok || res.status === 204) return;
      }
    }
    await playerRef.current?.pause();
  }, []);

  const resume = useCallback(async () => {
    await playerRef.current?.resume();
  }, []);

  return { status, playerError, ensureDevice, reconnect, preparePlayback, play, pause, resume };
}
