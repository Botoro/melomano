const PDF_WIDTH = 841.89;
const PDF_HEIGHT = 595.28;
const PDF_MARGIN = 28.35;
const CARD_GAP = 12;
const CARD_WIDTH = 1080;
const CARD_HEIGHT = 1500;

const encoder = new TextEncoder();

export function cartillasPdf(jpegCards: Uint8Array[]): Blob {
  if (jpegCards.length === 0) throw new Error("No hay cartillas para incluir en el PDF.");

  const pageCards: Uint8Array[][] = [];
  for (let i = 0; i < jpegCards.length; i += 2) {
    pageCards.push(jpegCards.slice(i, i + 2));
  }

  const chunks: Uint8Array[] = [];
  let nextObjectId = 3;
  const pages = pageCards.map((cards) => {
    const pageId = nextObjectId++;
    const contentId = nextObjectId++;
    const imageIds = cards.map(() => nextObjectId++);
    return { cards, pageId, contentId, imageIds };
  });
  const offsets = Array.from({ length: nextObjectId }, () => 0);
  let length = 0;

  function append(chunk: Uint8Array) {
    chunks.push(chunk);
    length += chunk.byteLength;
  }

  function addObject(id: number, contents: Uint8Array[]) {
    offsets[id] = length;
    append(encoder.encode(`${id} 0 obj\n`));
    for (const content of contents) append(content);
    append(encoder.encode("\nendobj\n"));
  }

  append(encoder.encode("%PDF-1.4\n"));
  addObject(1, [encoder.encode("<< /Type /Catalog /Pages 2 0 R >>")]);

  addObject(
    2,
    [encoder.encode(`<< /Type /Pages /Kids [${pages.map(({ pageId }) => `${pageId} 0 R`).join(" ")}] /Count ${pages.length} >>`)],
  );

  const scale = Math.min(
    (PDF_HEIGHT - PDF_MARGIN * 2) / CARD_HEIGHT,
    (PDF_WIDTH - PDF_MARGIN * 2 - CARD_GAP) / (CARD_WIDTH * 2),
  );
  const width = CARD_WIDTH * scale;
  const height = CARD_HEIGHT * scale;
  const y = (PDF_HEIGHT - height) / 2;

  pages.forEach(({ cards, pageId, contentId, imageIds }) => {
    const rowWidth = cards.length * width + (cards.length - 1) * CARD_GAP;
    const xStart = (PDF_WIDTH - rowWidth) / 2;
    const content = encoder.encode(
      cards
        .map((_, index) => {
          const x = xStart + index * (width + CARD_GAP);
          return `q\n${width} 0 0 ${height} ${x} ${y} cm\n/Im${index} Do\nQ`;
        })
        .join("\n"),
    );
    const imageResources = imageIds.map((id, index) => `/Im${index} ${id} 0 R`).join(" ");

    addObject(
      pageId,
      [
        encoder.encode(
          `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PDF_WIDTH} ${PDF_HEIGHT}] /Resources << /XObject << ${imageResources} >> >> /Contents ${contentId} 0 R >>`,
        ),
      ],
    );
    addObject(
      contentId,
      [
        encoder.encode(`<< /Length ${content.byteLength} >>\nstream\n`),
        content,
        encoder.encode("\nendstream"),
      ],
    );
    cards.forEach((jpeg, index) => {
      addObject(
        imageIds[index],
        [
          encoder.encode(
            `<< /Type /XObject /Subtype /Image /Width ${CARD_WIDTH} /Height ${CARD_HEIGHT} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.byteLength} >>\nstream\n`,
          ),
          jpeg,
          encoder.encode("\nendstream"),
        ],
      );
    });
  });

  const xrefOffset = length;
  const xref = [
    `xref\n0 ${offsets.length}\n`,
    "0000000000 65535 f \n",
    ...offsets.slice(1).map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`),
    `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`,
  ].join("");
  append(encoder.encode(xref));

  const pdf = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    pdf.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new Blob([pdf], { type: "application/pdf" });
}
