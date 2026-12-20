import { parseHTML } from "linkedom";
import { createHash } from "node:crypto";
import path from "node:path";
import type { TextBlock } from "./funnelCapture.js";

function blockElement(document: Document, block: TextBlock) {
  return document.querySelector(
    block.textNode!==undefined?`[data-funnel-text~="${block.id}"]`:`[${block.kind === "html" ? "data-funnel-block" : "data-funnel-" + block.attribute}="${block.id}"]`,
  );
}

export function applyBlock(
  document: Document,
  block: TextBlock,
  translated: string,
  elementOverride?: Element,
) {
  const element = elementOverride ?? blockElement(document, block);
  if (!element) throw Error("Bloco de texto em falta: " + block.id);
  if(block.textNode!==undefined){
    if(/<[^>]+>/.test(translated))throw Error('HTML inesperado num nó de texto.');
    const node=element.childNodes[Number(element.getAttribute('data-funnel-text-'+block.id)??block.textNode)];if(!node||node.nodeType!==3)throw Error('Nó de texto em falta: '+block.id);
    node.nodeValue=parseHTML('<html><body>'+translated+'</body></html>').document.body.textContent;return;
  }
  if (block.kind === "attribute") {
    element.setAttribute(block.attribute!, translated);
    return;
  }
  const fragment = parseHTML(
    `<html><body><div id="fragment">${translated}</div></body></html>`,
  ).document.querySelector("#fragment")!;
  const source = Array.from(element.querySelectorAll("*")),
    target = Array.from(fragment.querySelectorAll("*"));
  if (
    source.length !== target.length ||
    source.some(
      (n, i) =>
        n.tagName !== target[i].tagName ||
        n.parentElement?.tagName !==
          (target[i].parentElement === fragment
            ? element.tagName
            : target[i].parentElement?.tagName),
    )
  )
    throw Error(
      "A tradução alterou a estrutura ou a ênfase do bloco " + block.id,
    );
  for (const [i, node] of target.entries()) {
    if (node.attributes.length)
      throw Error("A tradução introduziu atributos HTML.");
    for (const attr of Array.from(source[i].attributes))
      node.setAttribute(attr.name, attr.value);
  }
  element.replaceChildren(...Array.from(fragment.childNodes));
}

export function validateBlock(block: TextBlock, translated: string) {
  if(block.textNode!==undefined){if(/<[^>]+>/.test(translated))throw Error('HTML inesperado num nó de texto.');return;}
  if (block.kind === "attribute") {
    if (/<[^>]+>/.test(translated))
      throw Error("HTML inesperado num atributo.");
    return;
  }
  const { document } = parseHTML(
    `<html><body><div data-funnel-block="${block.id}">${block.source}</div></body></html>`,
  );
  applyBlock(document, block, translated);
}
export const assetKey = (file: string) =>
  createHash("sha256").update(file).digest("hex").slice(0, 24);
export function localProjectFile(project: string, relative: string) {
  const file = path.resolve(project, relative);
  if (!file.startsWith(path.resolve(project) + path.sep))
    throw Error("Ficheiro fora do projeto.");
  return file;
}
