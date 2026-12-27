import { shuffle } from "@/lib/game";
import { CATEGORIES } from "@/lib/group";

const SIZE = 5;
const W = 1080;
const H = 1500;
const MARGIN = 60;
const GAP = 15;
const CELL = (W - MARGIN * 2 - GAP * (SIZE - 1)) / SIZE;

// Índices de CATEGORIES, de izquierda a derecha y de arriba abajo, igual que la cartilla física.
const LAYOUT = [
  2, 4, 3, 0, 4,
  2, 1, 4, 1, 2,
  0, 3, 0, 2, 1,
  1, 4, 3, 1, 3,
  2, 3, 0, 4, 0,
];

export const CARTILLA_COLORS = LAYOUT.map((i) => CATEGORIES[i].color);

export const CARTILLA_SIZE = SIZE;

// Cada participante recibe una distribución distinta, con los mismos 5 colores por categoría.
export function randomCardColors(): string[] {
  const per = (SIZE * SIZE) / CATEGORIES.length;
  return shuffle(CATEGORIES.flatMap((c) => Array.from({ length: per }, () => c.color)));
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function mixWithWhite(hex: string, amount: number): string {
  const n = parseInt(hex.slice(1), 16);
  const mix = (shift: number) => Math.round(((n >> shift) & 255) * (1 - amount) + 255 * amount);
  return `rgb(${mix(16)}, ${mix(8)}, ${mix(0)})`;
}

export function drawCartilla(canvas: HTMLCanvasElement, colors: string[]) {
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  ctx.fillStyle = "#15151f";
  roundRect(ctx, 0, 0, W, H, 56);
  ctx.fill();

  colors.forEach((color, i) => {
    const col = i % SIZE;
    const row = Math.floor(i / SIZE);
    const x = MARGIN + col * (CELL + GAP);
    const y = MARGIN + row * (CELL + GAP);
    const cx = x + CELL / 2;
    const cy = y + CELL / 2;
    const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, CELL / 1.2);
    glow.addColorStop(0, mixWithWhite(color, 0.25));
    glow.addColorStop(1, color);
    ctx.fillStyle = glow;
    roundRect(ctx, x, y, CELL, CELL, 18);
    ctx.fill();
  });

  const gridBottom = MARGIN + SIZE * CELL + (SIZE - 1) * GAP;
  ctx.fillStyle = "#ff5c8a";
  ctx.font = "bold 96px Arial, Helvetica, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("MELOMANIA", W / 2, gridBottom + 90);

  ctx.fillStyle = "#f2f2f7";
  roundRect(ctx, MARGIN, gridBottom + 140, W - MARGIN * 2, H - gridBottom - 140 - MARGIN, 30);
  ctx.fill();
}

export function cartillaBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("No se pudo generar la imagen"))), "image/png"),
  );
}
