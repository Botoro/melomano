import Link from "next/link";
import { CartillasPanel } from "@/components/cartillas-panel";

export default function CartillaPage() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-col gap-6 px-4 pb-16 pt-4">
      <header className="flex items-center justify-between">
        <Link
          href="/"
          className="inline-flex items-center gap-2 rounded-full border border-line bg-card px-4 py-2 text-sm font-medium text-foreground transition hover:border-violet/60"
        >
          Inicio
        </Link>
        <span className="text-xs tracking-[0.2em] text-muted">CARTILLAS</span>
      </header>
      <CartillasPanel />
    </main>
  );
}
