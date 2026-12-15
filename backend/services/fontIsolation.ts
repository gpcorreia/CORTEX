/** Font-face is global even inside @scope. Keep source font versions from
 * overriding identically named template families. System fonts stay untouched. */
export function fontAliases(styles: string[], namespace: string) {
  const aliases: Record<string, string> = {};
  for (const css of styles)
    for (const face of css.matchAll(/@font-face\s*\{[^}]*\}/gi)) {
      const family = face[0]
        .match(/font-family\s*:\s*([^;}]+)/i)?.[1]
        ?.replace(/["']/g, "")
        .trim();
      if (family)
        aliases[family.toLowerCase()] =
          `${namespace}-${family.replace(/[^a-z0-9_-]/gi, "-")}`;
    }
  return aliases;
}
function familyValue(value: string, aliases: Record<string, string>) {
  for (const [family, alias] of Object.entries(aliases)) {
    const escaped = family.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    value = value.replace(
      new RegExp(
        `(^|[\\s,(])(?:"${escaped}"|'${escaped}'|${escaped})(?=$|[\\s,)])`,
        "gi",
      ),
      (_all, prefix) => prefix + '"' + alias + '"',
    );
  }
  return value;
}
export function rewriteFontDeclarations(
  css: string,
  aliases: Record<string, string>,
) {
  return css.replace(
    /(^|[;{]\s*)((?:font(?:-family)?|--[\w-]*font[\w-]*)\s*:\s*)([^;}]+)/gi,
    (_all, prefix, property, value) =>
      prefix + property + familyValue(value, aliases),
  );
}
export function applyInlineFontAliases(
  root: Element,
  aliases: Record<string, string>,
  ownLibrary?: Element,
) {
  for (const element of [
    root,
    ...root.querySelectorAll("[style],[font-family]"),
  ]) {
    if (element.closest('[data-font-origin="template"]')) continue;
    const library = element.closest("[data-library-component]");
    if (library && library !== ownLibrary) continue;
    if (element.hasAttribute("style"))
      element.setAttribute(
        "style",
        rewriteFontDeclarations(element.getAttribute("style")!, aliases),
      );
    if (element.hasAttribute("font-family"))
      element.setAttribute(
        "font-family",
        familyValue(element.getAttribute("font-family")!, aliases),
      );
  }
}

/** Lift global font declarations without losing their media/support/layer
 * conditions. A regex alone incorrectly activates mobile/print font variants. */
export function extractFontFaces(css: string) {
  const faces: { css: string; conditions: string[] }[] = [];
  function brace(text: string, start: number, closing = false) {
    let depth = closing ? 1 : 0,
      quote = "",
      comment = false;
    for (let i = start; i < text.length; i++) {
      const c = text[i],
        next = text[i + 1];
      if (comment) {
        if (c === "*" && next === "/") {
          comment = false;
          i++;
        }
        continue;
      }
      if (quote) {
        if (c === "\\") {
          i++;
          continue;
        }
        if (c === quote) quote = "";
        continue;
      }
      if (c === "/" && next === "*") {
        comment = true;
        i++;
        continue;
      }
      if (c === '"' || c === "'") {
        quote = c;
        continue;
      }
      if (c === "\\") {
        i++;
        continue;
      }
      if (c === "{") {
        if (!closing) return i;
        depth++;
      }
      if (c === "}" && closing && --depth === 0) return i;
    }
    return -1;
  }
  function walk(text: string, conditions: string[]): string {
    let output = "",
      cursor = 0;
    while (cursor < text.length) {
      const open = brace(text, cursor);
      if (open < 0) {
        output += text.slice(cursor);
        break;
      }
      const close = brace(text, open + 1, true);
      if (close < 0)
        throw Error("CSS com bloco incompleto durante a recolha de fontes.");
      const header = text.slice(cursor, open),
        body = text.slice(open + 1, close);
      const match = header.match(
        /(?:^|;)(\s*(?:\/\*[\s\S]*?\*\/\s*)*)(@(font-face|media|supports|layer|container|scope|document|starting-style)\b[\s\S]*)$/i,
      );
      if (!match) {
        output += text.slice(cursor, close + 1);
        cursor = close + 1;
        continue;
      }
      const rule = match[2],
        kind = match[3].toLowerCase(),
        prefix = header.slice(0, header.length - rule.length);
      if (kind === "font-face") {
        output += prefix;
        faces.push({
          css: rule + "{" + body + "}",
          conditions: [...conditions],
        });
      } else
        output +=
          header +
          "{" +
          walk(body, kind === "scope" ? conditions : [...conditions, rule]) +
          "}";
      cursor = close + 1;
    }
    return output;
  }
  return { css: walk(css, []), faces };
}
