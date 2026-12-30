import "server-only";

type SpotifyCooldown = {
  until: number;
  reason: string | null;
};

const cooldowns = new Map<string, SpotifyCooldown>();

function retryDelayMs(value: string | null): number | null {
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
  const date = Date.parse(value);
  return Number.isNaN(date) ? null : Math.max(0, date - Date.now());
}

export function getSpotifyRateLimit(profileId: string) {
  const cooldown = cooldowns.get(profileId);
  if (!cooldown) return null;
  const remainingMs = cooldown.until - Date.now();
  if (remainingMs <= 0) {
    cooldowns.delete(profileId);
    return null;
  }
  return {
    reason: cooldown.reason,
    retryAfter: String(Math.ceil(remainingMs / 1000)),
  };
}

export function recordSpotifyRateLimit(
  profileId: string,
  retryAfter: string | null,
  reason: string | null,
) {
  const delayMs = retryDelayMs(retryAfter) ?? 60_000;
  cooldowns.set(profileId, {
    until: Date.now() + Math.max(delayMs, 1_000),
    reason,
  });
}

export function clearSpotifyRateLimit(profileId: string) {
  cooldowns.delete(profileId);
}
