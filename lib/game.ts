export type TimelineCard = { id: string; year: number };

export const CLIP_MS = 20_000;

// Fragmento fijo por carta: el mismo id siempre empieza en el mismo punto.
export function clipStartMs(seed: string, durationMs: number): number {
  const span = Math.max(0, durationMs - CLIP_MS);
  if (span === 0) return 0;
  let hash = 0;
  for (const char of seed) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return hash % span;
}

export function shuffle<T>(items: readonly T[]): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

// `index` es el hueco donde se inserta: 0 = antes de la primera carta, board.length = después de la última.
export function isCorrectSlot(board: readonly TimelineCard[], index: number, year: number): boolean {
  const before = board[index - 1];
  const after = board[index];
  if (before && year < before.year) return false;
  if (after && year > after.year) return false;
  return true;
}

// Más cartas por colocar (canciones − iniciales) = más difícil.
export function difficultyOf(levels: number, initialCards: number): "Fácil" | "Medio" | "Difícil" {
  const toPlace = levels - initialCards;
  if (toPlace >= 7) return "Difícil";
  if (toPlace >= 4) return "Medio";
  return "Fácil";
}

export function difficultyChipClass(difficulty: "Fácil" | "Medio" | "Difícil"): string {
  if (difficulty === "Fácil") return "bg-green-500/20 text-green-400";
  if (difficulty === "Medio") return "bg-yellow-500/20 text-yellow-300";
  return "bg-red-500/20 text-red-400";
}

export function isValidInt(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function isUuid(value: string): boolean {
  return UUID.test(value);
}
