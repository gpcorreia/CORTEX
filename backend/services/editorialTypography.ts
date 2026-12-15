import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";

/** User-approved adaptation policy. Only competitor-derived editorial fields
 * carry these markers; navbar, footer, hero and template UI keep their styles. */
export const editorialTypographyPolicy = {
  fontFamily: "Poppins",
  headlinePx: 26,
  textPx: 18,
};
export const editorialTypographyCss = `
[data-editorial-type="headline"]{font-family:Poppins!important;font-size:26px!important}
[data-editorial-type="text"]{font-family:Poppins!important;font-size:18px!important}
[data-editorial-type] :is(span,strong,b,em,i,u,s,a){font-family:inherit!important;font-size:inherit!important}
`;

let fontCss: Promise<string> | undefined;
/** Stable local font package; no dependency on the competitor's font URLs. */
export function localPoppinsFontCss() {
  return (fontCss ||= (async () => {
    const resolve = createRequire(import.meta.url).resolve;
    const styles: string[] = [];
    for (const weight of [400, 500, 600, 700]) {
      const file = resolve(`@fontsource/poppins/${weight}.css`);
      let css = await readFile(file, "utf8");
      css = css.replace(/,\s*url\([^)]*\.woff\)\s*format\(['"]woff['"]\)/g, "");
      for (const match of [...css.matchAll(/url\(\.\/([^)]*\.woff2)\)/g)]) {
        const bytes = await readFile(path.join(path.dirname(file), match[1]));
        css = css.replaceAll(
          match[0],
          `url(data:font/woff2;base64,${bytes.toString("base64")})`,
        );
      }
      styles.push(css);
    }
    return styles.join("\n");
  })());
}
