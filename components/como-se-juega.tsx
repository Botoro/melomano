import { CATEGORIES } from "@/lib/group";

type ComoSeJuegaModalProps = {
  open: boolean;
  onClose: () => void;
};

export function ComoSeJuegaModal({ open, onClose }: ComoSeJuegaModalProps) {
  return (
    <div
      className={`fixed inset-0 z-50 flex items-end justify-center bg-black/75 sm:items-center sm:p-4 ${
        open ? "" : "hidden"
      }`}
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="como-jugar-title"
        onClick={(e) => e.stopPropagation()}
        className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-t-3xl border border-line bg-background p-5 text-justify sm:rounded-3xl"
      >
        <div className="mb-4 flex items-center justify-between">
          <p id="como-jugar-title" className="text-xs tracking-[0.2em] text-muted">CÓMO SE JUEGA</p>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full border border-line px-4 py-2 text-sm text-muted transition hover:text-foreground"
          >
            Cerrar
          </button>
        </div>
        <div className="flex flex-col gap-5 text-sm leading-relaxed">
          <section className="flex flex-col gap-2">
            <h3 className="text-base font-bold">Antes de empezar</h3>
            <ol className="flex list-decimal flex-col gap-1 pl-5">
              <li>El DJ elige la playlist y la dificultad.</li>
              <li>
                Después, el DJ envía los cartones: entra a <strong>Cartones</strong>, pulsa{" "}
                <strong>Crear sesión y QR</strong> y comparte el QR con el grupo.
              </li>
              <li>
                Cada jugador necesita su <strong>teléfono</strong> para escanear el QR y recibir su propio cartón.
              </li>
              <li>Guarda el QR durante toda la partida: escanearlo de nuevo muestra el mismo cartón.</li>
            </ol>
          </section>
          <section className="flex flex-col gap-2">
            <h3 className="text-base font-bold">Objetivo</h3>
            <p>
              Completar una <strong>fila</strong> o una <strong>columna</strong> de tu cartón. La primera persona
              que la complete dice <strong>¡Línea completa!</strong>
            </p>
          </section>
          <section className="flex flex-col gap-2">
            <h3 className="text-base font-bold">Los roles</h3>
            <p>
              <strong>El DJ:</strong> el grupo elige a una persona para controlar la partida: gira las categorías,
              pone la música y revela la respuesta. El DJ también puede jugar con su cartón.
            </p>
            <p>
              <strong>Los jugadores:</strong> escuchan, debaten y marcan su cartón.
            </p>
          </section>
          <section className="flex flex-col gap-2">
            <h3 className="text-base font-bold">Cada ronda</h3>
            <ol className="flex list-decimal flex-col gap-1 pl-5">
              <li>El DJ elige la playlist y la dificultad (Cara A o Cara B).</li>
              <li>Pulsa <strong>Girar categorías</strong> y la ruleta se detiene en una categoría.</li>
              <li>Suena un fragmento de la canción durante 25 segundos. El grupo escucha y debate la respuesta.</li>
              <li>Pulsa <strong>Revelar respuesta</strong> para ver la canción y el año. La música se detiene.</li>
              <li>Quienes aciertan la pregunta de la categoría marcan una casilla de ese color en su cartón.</li>
              <li>Para la siguiente ronda, pulsa <strong>Girar nuevamente</strong>.</li>
            </ol>
          </section>
          <section className="flex flex-col gap-2">
            <h3 className="text-base font-bold">Categorías</h3>
            <ul className="flex flex-col gap-1">
              <li><strong>Nombre cantante o grupo:</strong> ¿quién canta?</li>
              <li>
                <strong>¿Antes del 2000?:</strong> ¿la canción es de antes del año 2000? En Cara B se pregunta la
                duración (±15 segundos).
              </li>
              <li>
                <strong>Año:</strong> ¿en qué año salió? En Cara A hay ±4 años de margen; en Cara B, el año exacto.
              </li>
              <li><strong>Década:</strong> ¿de qué década es?</li>
              <li><strong>Título de canción:</strong> ¿cómo se llama?</li>
            </ul>
          </section>
          <section className="flex flex-col gap-2">
            <h3 className="text-base font-bold">Colores del cartón</h3>
            <p>Cada color del cartón corresponde a una categoría:</p>
            <ul className="grid grid-cols-1 gap-2">
              {CATEGORIES.map((category) => (
                <li key={category.title} className="flex items-center gap-3">
                  <span
                    aria-hidden
                    className="h-6 w-6 shrink-0 rounded-lg"
                    style={{ background: category.color }}
                  />
                  <span>{category.title}</span>
                </li>
              ))}
            </ul>
          </section>
          <section className="flex flex-col gap-2">
            <h3 className="text-base font-bold">Consejos</h3>
            <ul className="flex list-disc flex-col gap-1 pl-5">
              <li>Si la música no empieza sola, toca ▶ en el reproductor de la pantalla.</li>
              <li>Puedes pausar, reanudar o volver a escuchar el fragmento con los botones de la pantalla.</li>
              <li>Las canciones no se repiten hasta terminar la playlist.</li>
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}
