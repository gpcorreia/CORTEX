export const adsCtas = {
  "Learn More": "LEARN_MORE",
  "Shop Now": "SHOP_NOW",
} as const;

export type AdsCta = keyof typeof adsCtas;
export interface AdsCopyBlock {
  ids: number[];
  cta: AdsCta;
  headline: string;
  primaryText: string;
}

/** Parse the official END_AD format without treating hashtags as separators. */
export function parseAdsStrategy(source: string): AdsCopyBlock[] {
  const lines = source
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n")
    .split("\n");
  const blocks: AdsCopyBlock[] = [];
  const seen = new Set<number>();
  let index = 0;
  const fail = (message: string): never => {
    throw new Error(`Creative Strategy, linha ${index + 1}: ${message}`);
  };
  const skipBlankLines = () => {
    while (index < lines.length && !lines[index].trim()) index++;
  };
  while (index < lines.length) {
    if (!lines[index].trim()) {
      index++;
      continue;
    }
    const header = /^#\s+(\d+(?:\s*,\s*\d+)*)\s*$/.exec(lines[index]);
    if (!header) fail("esperado um cabeçalho como # 1 ou # 2,3,4.");
    const ids = header![1].split(",").map((value) => Number(value.trim()));
    for (const id of ids) {
      if (!Number.isSafeInteger(id) || id < 1)
        fail("ID deve ser um inteiro positivo.");
      if (seen.has(id)) fail(`ID ${id} duplicado.`);
      seen.add(id);
    }
    index++;
    skipBlankLines();
    const ctaLine = /^CTA:\s*(.*?)\s*$/.exec(lines[index] ?? "");
    const cta = ctaLine && (Object.keys(adsCtas) as AdsCta[]).find(
      name => name.toLowerCase() === ctaLine[1].replace(/\s+/g, " ").toLowerCase(),
    );
    if (!cta)
      fail("CTA em falta ou não suportado. Usa Learn More ou Shop Now.");
    index++;
    skipBlankLines();
    const headlineLine = /^H:\s*(.*?)\s*$/.exec(lines[index] ?? "");
    // H: may be empty like PT: (the competitor ad has no headline; Meta leaves Title blank).
    if (!headlineLine) fail("marcador H: em falta.");
    const headline = headlineLine![1];
    index++;
    skipBlankLines();
    const primaryLine = /^PT:[ \t]*(.*)$/.exec(lines[index] ?? "");
    if (!primaryLine) fail("marcador PT: em falta.");
    index++;
    const text: string[] = primaryLine![1] ? [primaryLine![1]] : [];
    while (index < lines.length && lines[index].trim() !== "END_AD") {
      // Hashtags and numeric headings are text. A full new ad header before
      // END_AD is a structural error, not permission to truncate Primary Text.
      let nextField = index + 1;
      while (nextField < lines.length && !lines[nextField].trim()) nextField++;
      if (
        /^#\s+\d+(?:\s*,\s*\d+)*\s*$/.test(lines[index]) &&
        /^CTA:/.test(lines[nextField] ?? "")
      )
        fail(`END_AD em falta antes do próximo bloco (${ids.join(", ")}).`);
      text.push(lines[index]);
      index++;
    }
    if (index >= lines.length)
      fail(`END_AD em falta para anúncio ${ids.join(", ")}.`);
    const primaryText = text.some((line) => line.trim()) ? text.join("\n") : "";
    blocks.push({ ids, cta: cta!, headline, primaryText });
    index++;
  }
  if (!blocks.length)
    throw new Error("Creative Strategy vazio: adiciona pelo menos um anúncio.");
  return blocks;
}

export function serializeAdsStrategy(blocks: AdsCopyBlock[]): string {
  return (
    blocks
      .map(
        (block) =>
          `# ${block.ids.join(",")}\nCTA: ${block.cta}\nH: ${block.headline}\nPT:\n${block.primaryText}\nEND_AD`,
      )
      .join("\n\n") + "\n"
  );
}

/** Matching is numeric; filenames cannot supply paths or arbitrary output names. */
export function indexAdsImages(names: string[]) {
  const images = new Map<number, string>();
  const errors: string[] = [];
  for (const name of names) {
    if (!/\.(?:png|jpe?g|webp|gif|avif)$/i.test(name)) continue;
    const match = /^(\d+)\.(?:png|jpe?g|webp|gif|avif)$/i.exec(name);
    if (!match) {
      errors.push(`${name}: usa um nome numérico como 8.jpg.`);
      continue;
    }
    const id = Number(match[1]);
    if (!Number.isSafeInteger(id) || id < 1) {
      errors.push(`${name}: número inválido.`);
      continue;
    }
    if (images.has(id)) {
      errors.push(`Imagem ${id} duplicada: ${images.get(id)} e ${name}.`);
      continue;
    }
    images.set(id, name);
  }
  return { images, errors };
}

export function matchAdsImages(blocks: AdsCopyBlock[], names: string[]) {
  const result = indexAdsImages(names);
  const ids = new Set(blocks.flatMap((block) => block.ids));
  const missing = [...ids]
    .filter((id) => !result.images.has(id))
    .sort((a, b) => a - b);
  const unmatched = [...result.images.keys()]
    .filter((id) => !ids.has(id))
    .sort((a, b) => a - b);
  return { ...result, missing, unmatched };
}
