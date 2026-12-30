export type Difficulty = "facil" | "dificil";

export type Category = {
  title: string;
  titleByDifficulty?: Partial<Record<Difficulty, string>>;
  sub?: Partial<Record<Difficulty, string>>;
  color: string;
  ink: string;
};

export const CATEGORIES: Category[] = [
  { title: "Nombre cantante o grupo", color: "#c6f753", ink: "#0a0a14" },
  {
    title: "¿Antes del 2000?",
    titleByDifficulty: { dificil: "Duración" },
    sub: { dificil: "±15 segundos" },
    color: "#ff5c8a",
    ink: "#0a0a14",
  },
  { title: "Año", sub: { facil: "±4 años", dificil: "Exacto" }, color: "#f5d142", ink: "#0a0a14" },
  { title: "Década", color: "#7c5cff", ink: "#f2f2f7" },
  { title: "Título de canción", color: "#3b9bff", ink: "#0a0a14" },
];

export const ROUND_MS = 25_000;

export const LEVELS: { id: Difficulty; label: string; face: string }[] = [
  { id: "facil", label: "Fácil", face: "Cara A" },
  { id: "dificil", label: "Difícil", face: "Cara B" },
];
