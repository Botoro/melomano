"use client";

import { useCallback, useEffect, useRef } from "react";

type SpotifyPlayer = {
  connect(): Promise<boolean>;
  disconnect(): void;
  pause(): Promise<void>;
  resume(): Promise<void>;
  addListener(event: string, cb: (arg: { device_id: string }) => void): boolean;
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

export function useSpotifyPlayer() {
  const playerRef = useRef<SpotifyPlayer | null>(null);
  const deviceIdRef = useRef<string | null>(null);

  useEffect(() => {
    const win = window as SpotifyWindow;
    win.onSpotifyWebPlaybackSDKReady = () => {
      const player = new win.Spotify!.Player({
        name: "MeloMania Grupo",
        volume: 0.8,
        getOAuthToken: async (cb) => {
          const res = await fetch("/api/spotify/token");
          const data = await res.json();
          cb(data.accessToken);
        },
      });
      player.addListener("ready", ({ device_id }) => {
        deviceIdRef.current = device_id;
      });
      player.addListener("not_ready", () => {
        deviceIdRef.current = null;
      });
      playerRef.current = player;
    };

    if (!document.getElementById("spotify-sdk")) {
      const script = document.createElement("script");
      script.id = "spotify-sdk";
      script.src = "https://sdk.scdn.co/spotify-player.js";
      script.async = true;
      document.body.appendChild(script);
    } else if (win.Spotify) {
      win.onSpotifyWebPlaybackSDKReady();
    }

    return () => {
      playerRef.current?.disconnect();
      playerRef.current = null;
    };
  }, []);

  // Debe llamarse desde un toque del usuario: Safari/iOS no reproduce audio sin gesto.
  const ensureDevice = useCallback(async () => {
    const player = playerRef.current;
    if (!player) throw new Error("El reproductor de Spotify todavía no está listo");
    if (!deviceIdRef.current) {
      const connected = await player.connect();
      if (!connected) throw new Error("No se pudo conectar el reproductor de Spotify");
    }
    for (let i = 0; i < 25 && !deviceIdRef.current; i++) {
      await new Promise((r) => setTimeout(r, 200));
    }
    if (!deviceIdRef.current) throw new Error("El reproductor de Spotify no respondió");
  }, []);

  const reconnect = useCallback(async () => {
    const player = playerRef.current;
    if (!player) throw new Error("El reproductor de Spotify todavía no está listo");
    player.disconnect();
    deviceIdRef.current = null;
    const connected = await player.connect();
    if (!connected) throw new Error("No se pudo reconectar el reproductor de Spotify");
    for (let i = 0; i < 25 && !deviceIdRef.current; i++) {
      await new Promise((r) => setTimeout(r, 200));
    }
    if (!deviceIdRef.current) throw new Error("El reproductor de Spotify no respondió");
  }, []);

  const play = useCallback(async (spotifyTrackId: string, startMs: number) => {
    const deviceId = deviceIdRef.current;
    if (!deviceId) throw new Error("El reproductor de la web no está activo");

    const tokenRes = await fetch("/api/spotify/token");
    if (!tokenRes.ok) throw new Error("Sesión de Spotify caducada");
    const { accessToken } = await tokenRes.json();
    const headers = { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" };

    // Spotify tarda un momento en registrar el reproductor recién conectado: reintentamos antes de fallar.
    for (let attempt = 0; ; attempt++) {
      const transfer = await fetch("https://api.spotify.com/v1/me/player", {
        method: "PUT",
        headers,
        body: JSON.stringify({ device_ids: [deviceId], play: false }),
      });
      if (transfer.status !== 404) break;
      if (attempt >= 4) {
        throw new Error("El reproductor de Spotify todavía se está conectando. Pulsa de nuevo en unos segundos.");
      }
      if (attempt === 1) await playerRef.current?.connect();
      await new Promise((r) => setTimeout(r, 1000));
    }

    const res = await fetch(`https://api.spotify.com/v1/me/player/play?device_id=${deviceId}`, {
      method: "PUT",
      headers,
      body: JSON.stringify({ uris: [`spotify:track:${spotifyTrackId}`], position_ms: startMs }),
    });
    if (res.status === 403) throw new Error("Spotify necesita una cuenta Premium para reproducir");
    if (!res.ok && res.status !== 204) throw new Error(`No se pudo reproducir (${res.status})`);
  }, []);

  const pause = useCallback(async () => {
    const deviceId = deviceIdRef.current;
    if (deviceId) {
      const tokenRes = await fetch("/api/spotify/token");
      if (tokenRes.ok) {
        const { accessToken } = await tokenRes.json();
        const res = await fetch(`https://api.spotify.com/v1/me/player/pause?device_id=${deviceId}`, {
          method: "PUT",
          headers: { Authorization: `Bearer ${accessToken}` },
        });
        if (res.ok || res.status === 204) return;
      }
    }
    await playerRef.current?.pause();
  }, []);

  const resume = useCallback(async () => {
    await playerRef.current?.resume();
  }, []);

  return { ensureDevice, reconnect, play, pause, resume };
}
