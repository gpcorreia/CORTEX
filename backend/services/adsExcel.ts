import { inflateRawSync } from "node:zlib";
import { readFile } from "node:fs/promises";
import { DOMParser } from "linkedom";
import { adsCtas, type AdsCopyBlock } from "./adsStrategy.js";

// Small OpenXML ZIP reader/writer; no spreadsheet formulas or external links run.
export function unzipEntries(bytes: Buffer) {
  const entries = new Map<string, Buffer>();
  let end = bytes.length - 22;
  while (
    end >= Math.max(0, bytes.length - 65557) &&
    bytes.readUInt32LE(end) !== 0x06054b50
  )
    end--;
  if (end < 0) throw Error("Template XLSX inválido.");
  let cursor = bytes.readUInt32LE(end + 16);
  for (let i = 0; i < bytes.readUInt16LE(end + 10); i++) {
    if (bytes.readUInt32LE(cursor) !== 0x02014b50)
      throw Error("ZIP XLSX inválido.");
    const method = bytes.readUInt16LE(cursor + 10),
      length = bytes.readUInt32LE(cursor + 20);
    const nameLength = bytes.readUInt16LE(cursor + 28),
      extra = bytes.readUInt16LE(cursor + 30),
      comment = bytes.readUInt16LE(cursor + 32);
    const name = bytes.toString("utf8", cursor + 46, cursor + 46 + nameLength),
      offset = bytes.readUInt32LE(cursor + 42);
    const start =
      offset +
      30 +
      bytes.readUInt16LE(offset + 26) +
      bytes.readUInt16LE(offset + 28);
    const data = bytes.subarray(start, start + length);
    if (method !== 0 && method !== 8)
      throw Error("Compressão XLSX não suportada.");
    entries.set(
      name,
      method === 8
        ? inflateRawSync(data, { maxOutputLength: 32 * 1024 * 1024 })
        : data,
    );
    cursor += 46 + nameLength + extra + comment;
  }
  return entries;
}
function crc32(data: Buffer) {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc ^= byte;
    for (let b = 0; b < 8; b++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}
export function zipEntries(entries: Map<string, Buffer>) {
  const local: Buffer[] = [],
    central: Buffer[] = [];
  let offset = 0;
  for (const [name, data] of entries) {
    const n = Buffer.from(name),
      crc = crc32(data),
      h = Buffer.alloc(30),
      c = Buffer.alloc(46);
    h.writeUInt32LE(0x04034b50);
    h.writeUInt16LE(20, 4);
    h.writeUInt16LE(0x800, 6);
    h.writeUInt32LE(crc, 14);
    h.writeUInt32LE(data.length, 18);
    h.writeUInt32LE(data.length, 22);
    h.writeUInt16LE(n.length, 26);
    c.writeUInt32LE(0x02014b50);
    c.writeUInt16LE(20, 4);
    c.writeUInt16LE(20, 6);
    c.writeUInt16LE(0x800, 8);
    c.writeUInt32LE(crc, 16);
    c.writeUInt32LE(data.length, 20);
    c.writeUInt32LE(data.length, 24);
    c.writeUInt16LE(n.length, 28);
    c.writeUInt32LE(offset, 42);
    local.push(h, n, data);
    central.push(c, n);
    offset += h.length + n.length + data.length;
  }
  const cd = Buffer.concat(central),
    end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(entries.size, 8);
  end.writeUInt16LE(entries.size, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, cd, end]);
}
function sheetRows(entries: Map<string, Buffer>) {
  const xml = entries.get("xl/worksheets/sheet1.xml");
  if (!xml) throw Error("Template sem Sheet1.");
  const document = new DOMParser().parseFromString(
    xml.toString("utf8"),
    "text/xml",
  );
  return [...document.querySelectorAll("row")].map((row) =>
    [...row.querySelectorAll("c")].map(
      (cell) =>
        cell.querySelector("is")?.textContent ??
        cell.querySelector("v")?.textContent ??
        "",
    ),
  );
}
export async function inspectMetaTemplates(files: string[]) {
  const sheets = await Promise.all(
    files.map(async (file) => sheetRows(unzipEntries(await readFile(file)))),
  );
  if (
    sheets.some(
      (rows) => JSON.stringify(rows[0]) !== JSON.stringify(sheets[0][0]),
    )
  )
    throw Error("Os cabeçalhos dos templates Meta divergem.");
  const headers = sheets[0][0];
  const values = (header: string) =>
    new Set(
      sheets.flatMap((rows) =>
        rows
          .slice(1)
          .map((row) => row[headers.indexOf(header)])
          .filter(Boolean),
      ),
    );
  const expected: Record<string, string> = {
    "Campaign Objective": "Outcome Sales",
    "Campaign Status": "PAUSED",
    "Campaign Daily Budget": "100",
    "Optimized Event": "PURCHASE",
    "Optimization Goal": "OFFSITE_CONVERSIONS",
    "Buying Type": "AUCTION",
    "Campaign Bid Strategy": "Highest volume or value",
    "Billing Event": "IMPRESSIONS",
    "Creative Type": "Link Page Post Ad",
  };
  for (const [header, value] of Object.entries(expected))
    if (!values(header).has(value))
      throw Error(`Template Meta sem valor de referência ${header}: ${value}.`);
  for (const cta of Object.values(adsCtas))
    if (!values("Call to Action").has(cta))
      throw Error(`CTA não confirmado no template: ${cta}.`);
  return headers;
}
export interface AdsCampaignInput {
  startDate: string;
  startTime: string;
  dailyBudget: string;
  websiteUrl: string;
}
function escapeXml(s: string) {
  return s.replace(
    /[&<>"']/g,
    (c) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&apos;",
      })[c]!,
  );
}
function col(n: number) {
  let s = "";
  do {
    s = String.fromCharCode(65 + (n % 26)) + s;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return s;
}
export function metaRows(
  headers: string[],
  blocks: AdsCopyBlock[],
  input: AdsCampaignInput,
  brand: string,
  countries: string[],
) {
  const [year, month, day] = input.startDate.split("-");
  const [hour, minute] = input.startTime.split(":").map(Number);
  const start = `${month}/${day}/${year} ${hour % 12 || 12}:${String(minute).padStart(2, "0")}:00 ${hour < 12 ? "am" : "pm"}`;
  const common: Record<string, string> = {
    "Campaign Name": `${countries.join("/")} - ${brand}`,
    "Campaign Status": "PAUSED",
    "Campaign Objective": "Outcome Sales",
    "Buying Type": "AUCTION",
    "Campaign Daily Budget": input.dailyBudget,
    "Campaign Bid Strategy": "Highest volume or value",
    "New Objective": "Yes",
    "Ad Set Name": `No Targeting - ${day}/${month}`,
    "Ad Set Run Status": "PAUSED",
    "Ad Set Time Start": start,
    Countries: countries.join(", "),
    "Optimization Goal": "OFFSITE_CONVERSIONS",
    "Optimized Event": "PURCHASE",
    "Ad Status": "PAUSED",
    "Billing Event": "IMPRESSIONS",
    "Creative Type": "Link Page Post Ad",
    Link: input.websiteUrl,
  };
  for (const h of [
    ...Object.keys(common),
    "Ad Name",
    "Title",
    "Body",
    "Call to Action",
  ])
    if (!headers.includes(h)) throw Error(`Template sem coluna ${h}.`);
  return blocks
    .flatMap((b) =>
      b.ids.map((id) => ({
        ...common,
        "Ad Name": `${brand} ${id}`,
        Title: b.headline,
        Body: b.primaryText,
        "Call to Action": adsCtas[b.cta],
      })),
    )
    .sort(
      (a, b) =>
        Number(a["Ad Name"].split(" ").pop()) -
        Number(b["Ad Name"].split(" ").pop()),
    )
    .map((row) => headers.map((h) => row[h as keyof typeof row] ?? ""));
}
export function writeMetaWorkbook(headers: string[], rows: string[][]) {
  const sheet = `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${[headers, ...rows].map((row, r) => `<row r="${r + 1}">${row.map((v, c) => `<c r="${col(c)}${r + 1}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(v)}</t></is></c>`).join("")}</row>`).join("")}</sheetData></worksheet>`;
  const files: Record<string, string> = {
    "[Content_Types].xml":
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
    "_rels/.rels":
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    "xl/workbook.xml":
      '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>',
    "xl/_rels/workbook.xml.rels":
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
    "xl/worksheets/sheet1.xml": sheet,
  };
  return zipEntries(
    new Map(Object.entries(files).map(([k, v]) => [k, Buffer.from(v)])),
  );
}
