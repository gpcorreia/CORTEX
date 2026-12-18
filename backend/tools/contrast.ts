/** WCAG 2.x contrast helpers for brand colours used on our (white) templates. */
const channel = (v: number) => {
  const s = v / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};
export function luminance(hex: string) {
  const m = hex.replace("#", "");
  const full = m.length === 3 ? [...m].map((c) => c + c).join("") : m.slice(0, 6);
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16));
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}
export function contrastRatio(a: string, b: string) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
/** Logos sit on white navbars and accents carry white button text: 3:1 minimum. */
export const readableOnWhite = (hex: string) =>
  /^#[a-f0-9]{3}([a-f0-9]{3})?$/i.test(hex) && contrastRatio(hex, "#ffffff") >= 3;
