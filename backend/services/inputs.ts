import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { atomicWrite } from "./atomicWrite.js";
import {
  createProjectStructure,
  defaultProjectsDirectory,
  legacyProject,
  productSlug,
  projectDirectory,
  reserveProject,
} from "./productProject.js";
import { writeRunParameters } from "./workflowRun.js";
export interface CompetitorInput {
  advertorialUrl: string | null;
  salesPageUrl: string;
}
export interface Inputs {
  competitors: CompetitorInput[];
  createBrand: boolean;
  symbol?: boolean;
  sameProduct?: boolean;
  productImage: string | null;
  locale: string;
  currency: string;
}
export function validateInputs(value: unknown): Inputs {
  const v = value as Record<string, unknown>;
  if (!v || typeof v !== "object") throw new Error("Inputs inválidos.");
  const link = (value: unknown) => {
    if (typeof value !== "string")
      throw new Error("Preenche os dois links de cada concorrente.");
    let u: URL;
    try {
      u = new URL(value);
    } catch {
      throw new Error("Um dos links não é válido.");
    }
    if (!["https:", "http:"].includes(u.protocol) || u.username || u.password)
      throw new Error("Usa links HTTP ou HTTPS sem credenciais.");
    return u.href;
  };
  const optionalLink = (value: unknown) => {
    if (value === null || value === undefined || value === "") return null;
    return link(value);
  };
  // Older saved inputs had a single pair at the top level.
  const raw =
    v.competitors === undefined
      ? [{ advertorialUrl: v.advertorialUrl, salesPageUrl: v.salesPageUrl }]
      : v.competitors;
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > 3)
    throw new Error("Adiciona entre um e três concorrentes.");
  const competitors = raw.map((item) => {
    if (!item || typeof item !== "object")
      throw new Error("Concorrente inválido.");
    return {
      advertorialUrl: optionalLink(item.advertorialUrl),
      salesPageUrl: link(item.salesPageUrl),
    };
  });
  if (typeof v.createBrand !== "boolean")
    throw new Error("Escolhe a opção de branding.");
  if (v.symbol !== undefined && typeof v.symbol !== "boolean")
    throw new Error("Escolhe se a marca deve ter símbolo.");
  if (
    typeof v.locale !== "string" ||
    ![
      "nl-NL",
      "nl-BE",
      "en-GB",
      "en-US",
      "en-CA",
      "en-AU",
      "de-DE",
      "de-AT",
      "de-CH",
      "fr-FR",
      "fr-BE",
      "fr-CA",
      "es-ES",
      "it-IT",
      "pt-PT",
      "pt-BR",
      "sv-SE",
      "da-DK",
      "nb-NO",
      "fi-FI",
      "pl-PL",
    ].includes(v.locale)
  )
    throw new Error("Escolhe um idioma e mercado válidos.");
  if (
    typeof v.currency !== "string" ||
    ![
      "EUR",
      "GBP",
      "USD",
      "CAD",
      "AUD",
      "CHF",
      "SEK",
      "DKK",
      "NOK",
      "PLN",
      "BRL",
    ].includes(v.currency)
  )
    throw new Error("Escolhe uma moeda válida.");
  let productImage: string | null = null;
  if (v.productImage !== null && v.productImage !== undefined) {
    if (typeof v.productImage !== "string" || v.productImage.length > 7_000_000)
      throw new Error("Imagem demasiado grande.");
    const m =
      /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(
        v.productImage,
      );
    if (!m) throw new Error("Usa PNG, JPEG ou WebP.");
    const b = Buffer.from(m[2], "base64");
    const valid =
      m[1] === "png"
        ? b
            .subarray(0, 8)
            .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
        : m[1] === "jpeg"
          ? b[0] === 255 && b[1] === 216 && b[2] === 255
          : b.toString("ascii", 0, 4) === "RIFF" &&
            b.toString("ascii", 8, 12) === "WEBP";
    if (!valid || b.length > 5 * 1024 * 1024)
      throw new Error("Imagem inválida ou superior a 5 MB.");
    productImage = v.productImage;
  }
  if (v.sameProduct !== undefined && typeof v.sameProduct !== "boolean")
    throw new Error("Escolhe se o produto é igual ao do concorrente.");
  if (v.createBrand && !productImage && v.sameProduct !== true)
    throw new Error("Com branding, a fotografia do produto é obrigatória.");
  return {
    competitors,
    createBrand: v.createBrand,
    // Saved records created before this option preserve the previous behaviour.
    symbol: v.symbol === undefined ? true : v.symbol,
    ...(v.createBrand && v.sameProduct === true ? { sameProduct: true } : {}),
    productImage,
    locale: v.locale,
    currency: v.currency,
  };
}
const inputWrites = new Map<string, Promise<unknown>>();
export async function saveInputs(
  dir: string,
  id: string,
  inputs: Inputs,
  productName?: string,
  projectsDir = defaultProjectsDirectory(dir),
) {
  if (!/^[a-f0-9]{24}$/.test(id)) throw Error("Identificador inválido.");
  inputs = validateInputs(inputs);
  const key = path.resolve(dir, id + ".json");
  const pending = (inputWrites.get(key) ?? Promise.resolve())
    .catch(() => {})
    .then(async () => {
      const previous = await readInputs(dir, id, projectsDir);
      const name =
        productName ||
        previous?.productName ||
        new URL(inputs.competitors[0].salesPageUrl).hostname;
      const project =
        previous?.projectPath && previous.inputs.locale === inputs.locale
          ? previous.projectPath
          : ((await legacyProject(dir, id, projectsDir, inputs.locale)) ??
            (await reserveProject(
              projectsDir,
              `${productSlug(name)}-${inputs.locale.toLowerCase()}`,
            )));
      await createProjectStructure(project);
      const record = {
        productId: id,
        stage: 1,
        status: "inputs_saved",
        savedAt: new Date().toISOString(),
        inputs,
        productName: name,
        projectFolder: path.basename(project),
      };
      // The full record belongs to the project. data/inputs is only an ID locator.
      await atomicWrite(
        path.join(project, "inputs.json"),
        JSON.stringify(record, null, 2),
      );
      await writeRunParameters(project, inputs);
      try {
        await writeFile(
          path.join(project, "product.md"),
          `# ${name}\n\nLocale: ${inputs.locale}\nCurrency: ${inputs.currency}\nNew brand requested: ${inputs.createBrand}\n${inputs.competitors.map((c, i) => `Competitor ${i + 1}:\nAdvertorial: ${c.advertorialUrl ?? "Not supplied"}\nSales page: ${c.salesPageUrl}`).join("\n\n")}\n`,
          { flag: "wx" },
        );
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      }
      if (inputs.productImage) {
        const ext = inputs.productImage.startsWith("data:image/png")
          ? "png"
          : inputs.productImage.startsWith("data:image/jpeg")
            ? "jpg"
            : "webp";
        await writeFile(
          path.join(project, `brand/reference.${ext}`),
          Buffer.from(inputs.productImage.split(",")[1], "base64"),
        );
      }
      await mkdir(dir, { recursive: true });
      // Preserve the old data/inputs record when first adopting an existing project.
      if (previous && !previous.projectFolder)
        try {
          await writeFile(
            path.join(project, "run/inputs-legacy.json"),
            JSON.stringify(previous, null, 2),
            { flag: "wx" },
          );
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
        }
      await atomicWrite(
        key,
        JSON.stringify(
          { version: 1, productId: id, projectFolder: record.projectFolder },
          null,
          2,
        ),
      );
      console.log(
        `Inputs guardados: ${id} · ${inputs.competitors.length} concorrente(s)`,
      );
      return { ...record, projectPath: project };
    });
  inputWrites.set(key, pending);
  try {
    return await pending;
  } finally {
    if (inputWrites.get(key) === pending) inputWrites.delete(key);
  }
}
export async function readInputs(
  dir: string,
  id: string,
  projectsDir = defaultProjectsDirectory(dir),
) {
  if (!/^[a-f0-9]{24}$/.test(id)) throw Error("Identificador inválido.");
  let record;
  try {
    record = JSON.parse(await readFile(path.join(dir, id + ".json"), "utf8"));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw e;
  }
  if (record.inputs) return record; // Existing projects remain readable without migration.
  const project = projectDirectory(projectsDir, record.projectFolder);
  const saved = JSON.parse(
    await readFile(path.join(project, "inputs.json"), "utf8"),
  );
  if (saved.productId !== id || record.productId !== id || !saved.inputs)
    throw Error("Os inputs não pertencem a este produto.");
  return { ...saved, projectPath: project };
}
