import { readFile, writeFile } from "node:fs/promises";
import { chromium, type Page } from "playwright";

interface Bounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

async function artworkBounds(page: Page, svg: string): Promise<Bounds> {
  // Measure vector geometry in the same renderer as the preview. Raster alpha
  // bounds clip anything outside the current viewBox, and librsvg ignores SVG
  // textLength/lengthAdjust, which used to truncate Liftiva's final letter.
  return page.evaluate(async (source) => {
    const parsed = new DOMParser().parseFromString(source, "image/svg+xml");
    if (parsed.querySelector("parsererror") || parsed.documentElement.localName !== "svg")
      throw Error("O logo SVG é inválido.");
    document.body.replaceChildren(document.importNode(parsed.documentElement, true));
    await document.fonts.ready;
    const root = document.body.firstElementChild as unknown as SVGSVGElement;
    const box = root.getBBox();
    if (!box.width || !box.height) throw Error("O logo SVG está vazio.");
    const stroke = Math.max(0, ...[root, ...root.querySelectorAll("*")].map((node) => {
      const style = getComputedStyle(node);
      return style.stroke === "none" ? 0 : parseFloat(style.strokeWidth) || 0;
    })) / 2;
    return { left: box.x - stroke, top: box.y - stroke,
      right: box.x + box.width + stroke, bottom: box.y + box.height + stroke };
  }, svg);
}

/** Enforces a visually attached trademark and removes unused SVG canvas. */
export async function normalizeTrademarkLogo(file: string) {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    // Imported SVG scripts cannot execute; external assets never leave the host.
    const context = await browser.newContext({ javaScriptEnabled: false, serviceWorkers: "block" });
    await context.route("**/*", (route) => route.abort());
    const page = await context.newPage();
    await normalizeLogo(file, page);
  } finally {
    await browser.close();
  }
}

async function normalizeLogo(file: string, page: Page) {
  let original = await readFile(file, "utf8");
  // On Windows the AI's file write can turn ™ into "?" (or U+FFFD) through a legacy
  // code page (Enery Saver, 2026-12-19). A lone "?" text beside the wordmark, in a logo
  // without any ™, is that trademark: restore it instead of failing the whole brand.
  if (!/™|&#8482;|&#x2122;/i.test(original))
    original = original.replace(
      /(<text\b[^>]*>)\s*(?:\?|\uFFFD|&#63;)\s*(<\/text>)/i,
      "$1™$2",
    );
  // SVG permits the superscript inside the wordmark's <text>. Convert that
  // equivalent representation to a separate text node before positioning it.
  if (/<tspan\b[^>]*>\s*(?:™|&#0*8482;|&#x0*2122;)\s*<\/tspan>/i.test(original)) {
    original = await page.evaluate(async (source) => {
      const doc = new DOMParser().parseFromString(source, 'image/svg+xml');
      if (doc.querySelector('parsererror')) throw Error('O logo SVG é inválido.');
      document.body.replaceChildren(document.importNode(doc.documentElement, true));
      await document.fonts.ready;
      const root = document.body.firstElementChild as unknown as SVGSVGElement;
      for (const span of root.querySelectorAll('tspan')) {
        if (span.textContent?.trim() !== '™') continue;
        const word = span.closest('text');
        if (!word) continue;
        const position = span.getStartPositionOfChar(0), style = getComputedStyle(span);
        const mark = document.createElementNS('http://www.w3.org/2000/svg', 'text');
        for (const name of ['font-family', 'font-size', 'font-weight', 'font-style', 'fill', 'stroke', 'letter-spacing'])
          mark.setAttribute(name, style.getPropertyValue(name));
        if (word.hasAttribute('transform')) mark.setAttribute('transform', word.getAttribute('transform')!);
        mark.setAttribute('x', String(position.x));
        mark.setAttribute('y', String(position.y));
        mark.textContent = '™';
        word.after(mark);
        span.remove();
      }
      return new XMLSerializer().serializeToString(root);
    }, original);
  }
  const viewBox = original.match(
    /\bviewBox\s*=\s*["']\s*(-?[\d.]+)\s+(-?[\d.]+)\s+([\d.]+)\s+([\d.]+)\s*["']/i,
  );
  const trademark = original.match(
    /<text\b([^>]*)>\s*(?:™|&#8482;|&#x2122;)\s*<\/text>/i,
  );
  // A wordmark fully converted to outlines (™ included) does not depend on the
  // viewer's installed fonts. Accept it when the ™ is declared accessibly and
  // only tighten its canvas; the ™ position is then part of the drawn artwork.
  const outlinedTrademark = !trademark && /<path\b/i.test(original) &&
    /(?:aria-label\s*=\s*["'][^"']*(?:™|&#0*8482;|&#x0*2122;)|<title(?:\s[^>]*)?>[^<]*(?:™|&#0*8482;|&#x0*2122;))/i.test(original);
  if (viewBox && outlinedTrademark) {
    const box = await artworkBounds(page, original);
    const pad = Math.max(1, (box.bottom - box.top) * 0.025);
    await writeFile(file, original.replace(viewBox[0], `viewBox="${(box.left - pad).toFixed(2)} ${(box.top - pad).toFixed(2)} ${(box.right - box.left + pad * 2).toFixed(2)} ${(box.bottom - box.top + pad * 2).toFixed(2)}"`));
    return;
  }
  if (!viewBox || !trademark)
    throw Error("O logo tem de conter viewBox e o símbolo ™ como texto SVG (ou em contornos, declarado no aria-label/title).");
  const withoutTrademark = original.replace(trademark[0], "");
  const base = await artworkBounds(page, withoutTrademark);
  const baseRight = base.right;
  const fontSize = Number(
    trademark[1].match(/\bfont-size\s*=\s*["']([\d.]+)/i)?.[1] ?? 12,
  );
  // SVG fonts have left-side bearing before the visible T. A slight geometric
  // overlap keeps the visible trademark optically attached to the last glyph.
  const x = baseRight - Math.max(0.5, fontSize * 0.06);
  const attributes = /\bx\s*=\s*["'][^"']*["']/i.test(trademark[1])
    ? trademark[1].replace(
        /\bx\s*=\s*["'][^"']*["']/i,
        `x="${x.toFixed(2)}"`,
      )
    : `${trademark[1]} x="${x.toFixed(2)}"`;
  let normalized = original.replace(trademark[0], `<text${attributes}>™</text>`);
  const complete = await artworkBounds(page, normalized);
  const padding = Math.max(1, (complete.bottom - complete.top) * 0.025);
  normalized = normalized.replace(
    viewBox[0],
    `viewBox="${(complete.left - padding).toFixed(2)} ${(complete.top - padding).toFixed(2)} ${(complete.right - complete.left + padding * 2).toFixed(2)} ${(complete.bottom - complete.top + padding * 2).toFixed(2)}"`,
  );
  await writeFile(file, normalized);
}
