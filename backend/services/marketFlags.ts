// Flags of the market we sell in, for reviewer cards (never the competitor's country).
// Drawn by code (stripes and crosses) and kept in the product folder, so they are served and
// uploaded like any other project image. Dutch-language funnels sell in the Netherlands and
// Belgium: cards alternate NL, BE, NL…
import { mkdir, writeFile, access, readFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

type Flag = { stripes: "h" | "v"; colours: string[] } | { cross: [string, string] | [string, string, string] };
const FLAGS: Record<string, Flag> = {
  nl: { stripes: "h", colours: ["#AE1C28", "#FFFFFF", "#21468B"] },
  be: { stripes: "v", colours: ["#000000", "#FDDA24", "#EF3340"] },
  de: { stripes: "h", colours: ["#000000", "#DD0000", "#FFCE00"] },
  at: { stripes: "h", colours: ["#ED2939", "#FFFFFF", "#ED2939"] },
  fr: { stripes: "v", colours: ["#002395", "#FFFFFF", "#ED2939"] },
  it: { stripes: "v", colours: ["#009246", "#FFFFFF", "#CE2B37"] },
  ie: { stripes: "v", colours: ["#169B62", "#FFFFFF", "#FF883E"] },
  pl: { stripes: "h", colours: ["#FFFFFF", "#DC143C"] },
  lu: { stripes: "h", colours: ["#EF3340", "#FFFFFF", "#00A3E0"] },
  hu: { stripes: "h", colours: ["#CE2939", "#FFFFFF", "#477050"] },
  se: { cross: ["#006AA7", "#FECC00"] },
  dk: { cross: ["#C8102E", "#FFFFFF"] },
  fi: { cross: ["#FFFFFF", "#002F6C"] },
  no: { cross: ["#BA0C2F", "#FFFFFF", "#00205B"] },
};

/** Countries whose flags the reviewer cards show, in order, for a locale such as nl-NL. */
export function marketCountries(locale: string): string[] {
  const [language, region] = locale.toLowerCase().split(/[-_]/);
  if (language === "nl") return ["nl", "be"];
  const country = region || language;
  return FLAGS[country] ? [country] : [];
}

export function flagSvg(country: string, width = 90, height = 60) {
  const f = FLAGS[country];
  if (!f) throw Error("Bandeira sem desenho: " + country);
  let shapes = "";
  if ("stripes" in f) {
    const n = f.colours.length;
    f.colours.forEach((c, i) => {
      shapes += f.stripes === "h"
        ? `<rect x="0" y="${(height * i) / n}" width="${width}" height="${height / n + 0.5}" fill="${c}"/>`
        : `<rect x="${(width * i) / n}" y="0" width="${width / n + 0.5}" height="${height}" fill="${c}"/>`;
    });
  } else {
    const [bg, outer, inner] = f.cross;
    const cx = width * (5 / 16), cy = height / 2, t = height / 5;
    const bar = (w: number, c: string) =>
      `<rect x="${cx - w / 2}" y="0" width="${w}" height="${height}" fill="${c}"/><rect x="0" y="${cy - w / 2}" width="${width}" height="${w}" fill="${c}"/>`;
    shapes = `<rect width="${width}" height="${height}" fill="${bg}"/>` + bar(t, outer) + (inner ? bar(t / 2, inner) : "");
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${shapes}</svg>`;
}

/** Writes the market's flags into the product folder (once) and returns their project paths. */
/** The Trustpilot five-star image of our review cards, as a project file: the
 *  library markup points to img.funnelish.com, which the preview's CSP blocks. */
export async function ensureReviewStars(project: string): Promise<string> {
  const rel = "funil/library-assets/review-stars.webp";
  const file = path.join(project, rel);
  try {
    await access(file);
  } catch {
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, await readFile(new URL("../../funnelish-library/components/reviews/stars.webp", import.meta.url)));
  }
  return rel;
}

export async function ensureMarketFlags(project: string, locale: string): Promise<string[]> {
  const out: string[] = [];
  for (const country of marketCountries(locale)) {
    const rel = `funil/market-flags/${country}.png`;
    const file = path.join(project, rel);
    try {
      await access(file);
    } catch {
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, await sharp(Buffer.from(flagSvg(country))).png().toBuffer());
    }
    out.push(rel);
  }
  return out;
}
