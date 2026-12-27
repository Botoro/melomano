export type Difficulty = "facil" | "dificil";

export type Category = {
  title: string;
  sub?: Record<Difficulty, string>;
  color: string;
  ink: string;
};

export const CATEGORIES: Category[] = [
  { title: "Grupo o solista", color: "#c6f753", ink: "#0a0a14" },
  { title: "¿Antes del 2000?", color: "#ff5c8a", ink: "#0a0a14" },
  { title: "Año", sub: { facil: "±4 años", dificil: "Exacto" }, color: "#f5d142", ink: "#0a0a14" },
  { title: "Década", color: "#7c5cff", ink: "#f2f2f7" },
  { title: "Año", sub: { facil: "±2 años", dificil: "±3 años" }, color: "#3b9bff", ink: "#0a0a14" },
];

export const ROUND_MS = 25_000;

export const LEVELS: { id: Difficulty; label: string; face: string }[] = [
  { id: "facil", label: "Fácil", face: "Cara A" },
  { id: "dificil", label: "Difícil", face: "Cara B" },
];
