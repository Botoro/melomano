"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type EmbedEvent = { data?: { isPaused?: boolean; message?: string } };

type EmbedController = {
  addListener(event: string, callback: (event: EmbedEvent) => void): void;
  loadEntity(uri: string, preferVideo?: boolean, startAt?: number): void;
  play(): void;
  pause(): void;
  resume(): void;
  destroy(): void;
};

type IframeApi = {
  createController(
    element: HTMLElement,
    options: { uri: string; width: string; height: number },
    callback: (controller: EmbedController) => void,
  ): void;
};

type SpotifyIframeWindow = Window & {
  onSpotifyIframeApiReady?: (api: IframeApi) => void;
};

let cachedIframeApi: IframeApi | null = null;

export function useSpotifyIframePlayer(
  enabled: boolean,
  initialTrackId: string | null,
  controllerKey: string | null,
) {
  const containerRef = useRef<HTMLDivElement>(null);
  const controllerRef = useRef<EmbedController | null>(null);
  const [playback, setPlayback] = useState<{
    key: string | null;
    ready: boolean;
    isPlaying: boolean;
    error: string | null;
  }>({ key: null, ready: false, isPlaying: false, error: null });

  useEffect(() => {
    if (!enabled || !initialTrackId || !controllerKey || !containerRef.current) return;

    let disposed = false;
    const spotifyWindow = window as SpotifyIframeWindow;
    const previousReadyHandler = spotifyWindow.onSpotifyIframeApiReady;

    const createEmbed = (api: IframeApi) => {
      if (disposed || !containerRef.current) return;
      api.createController(
        containerRef.current,
        {
          uri: `spotify:track:${initialTrackId}`,
          width: "100%",
          height: 152,
        },
        (controller) => {
          if (disposed) {
            controller.destroy();
            return;
          }
          controllerRef.current = controller;
          controller.addListener("ready", () => {
            if (!disposed) {
              setPlayback({ key: controllerKey, ready: true, isPlaying: false, error: null });
            }
          });
          controller.addListener("playback_started", () => {
            if (!disposed) {
              setPlayback((current) => ({
                ...current,
                key: controllerKey,
                ready: true,
                isPlaying: true,
                error: null,
              }));
            }
          });
          controller.addListener("playback_update", (event) => {
            if (!disposed && typeof event.data?.isPaused === "boolean") {
              setPlayback((current) => ({
                ...current,
                key: controllerKey,
                ready: true,
                isPlaying: !event.data?.isPaused,
              }));
            }
          });
          controller.addListener("error", (event) => {
            if (!disposed) {
              setPlayback({
                key: controllerKey,
                ready: true,
                isPlaying: false,
                error: event.data?.message || "Spotify no pudo reproducir este tema.",
              });
            }
          });
        },
      );
    };

    const handleApiReady = (api: IframeApi) => {
      cachedIframeApi = api;
      previousReadyHandler?.(api);
      createEmbed(api);
    };

    spotifyWindow.onSpotifyIframeApiReady = handleApiReady;
    if (cachedIframeApi) {
      createEmbed(cachedIframeApi);
    } else {
      let script = document.getElementById("spotify-iframe-api") as HTMLScriptElement | null;
      if (!script) {
        script = document.createElement("script");
        script.id = "spotify-iframe-api";
        script.src = "https://open.spotify.com/embed/iframe-api/v1";
        script.async = true;
        script.onerror = () => {
          if (!disposed) {
            setPlayback({
              key: controllerKey,
              ready: false,
              isPlaying: false,
              error: "No se pudo cargar el Embed de Spotify.",
            });
          }
        };
        document.body.appendChild(script);
      } else {
        script.addEventListener(
          "error",
          () => {
            if (!disposed) {
              setPlayback({
                key: controllerKey,
                ready: false,
                isPlaying: false,
                error: "No se pudo cargar el Embed de Spotify.",
              });
            }
          },
          { once: true },
        );
      }
    }

    return () => {
      disposed = true;
      if (spotifyWindow.onSpotifyIframeApiReady === handleApiReady) {
        spotifyWindow.onSpotifyIframeApiReady = previousReadyHandler;
      }
      controllerRef.current?.destroy();
      controllerRef.current = null;
    };
  }, [enabled, initialTrackId, controllerKey]);

  const play = useCallback((trackId: string, startAtSeconds: number) => {
    const controller = controllerRef.current;
    if (!controller) throw new Error("El Spotify Embed todavía no está listo.");
    setPlayback((current) => ({ ...current, isPlaying: false, error: null }));
    controller.loadEntity(`spotify:track:${trackId}`, false, startAtSeconds);
    controller.play();
  }, []);

  const pause = useCallback(() => controllerRef.current?.pause(), []);
  const resume = useCallback(() => controllerRef.current?.resume(), []);

  const isCurrentTrack = enabled && playback.key === controllerKey;
  return {
    containerRef,
    ready: isCurrentTrack && playback.ready,
    isPlaying: isCurrentTrack && playback.isPlaying,
    error: isCurrentTrack ? playback.error : null,
    play,
    pause,
    resume,
  };
}
