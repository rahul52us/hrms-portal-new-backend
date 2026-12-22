/// <reference lib="es2022.intl" />
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pathToFileURL } from "node:url";
import type * as FontkitTypes from "fontkit";
import {
  beginText, Color, endText, PDFDocument, PDFFont, PDFHexString, PDFName,
  PDFOperator, PDFOperatorNames, PDFPage, popGraphicsState, pushGraphicsState, setFillingColor,
  setFontAndSize, setTextMatrix, showText,
} from "pdf-lib";

export type PayslipFontWeight = "Regular" | "Bold";
type FontkitModule = typeof FontkitTypes;
const scriptFamilies: Array<[number, number, string]> = [
  [0x0900, 0x097f, "NotoSansDevanagari"],
  [0x0980, 0x09ff, "NotoSansBengali"], [0x0a00, 0x0a7f, "NotoSansGurmukhi"],
  [0x0a80, 0x0aff, "NotoSansGujarati"], [0x0b00, 0x0b7f, "NotoSansOriya"],
  [0x0b80, 0x0bff, "NotoSansTamil"], [0x0c00, 0x0c7f, "NotoSansTelugu"],
  [0x0c80, 0x0cff, "NotoSansKannada"], [0x0d00, 0x0d7f, "NotoSansMalayalam"],
  [0xa8e0, 0xa8ff, "NotoSansDevanagari"],
];
const runtimeImport = new Function("specifier", "return import(specifier)") as (
  specifier: string
) => Promise<any>;
let fontkitModulePromise: Promise<FontkitModule> | null = null;
const faceCache = new Map<string, Promise<{ bytes: Buffer; face: FontkitTypes.Font }>>();
const segmenter = new Intl.Segmenter("en", { granularity: "grapheme" });
const clusters = (value: string) => Array.from(segmenter.segment(value), item => item.segment);
export const normalizePayslipPdfText = (value: unknown) => String(value ?? "").normalize("NFC").replace(/[\u0000-\u001f\u007f-\u009f]/g, " ").trim();

function getFontkit(): Promise<FontkitModule> {
  if (!fontkitModulePromise) {
    fontkitModulePromise = (async () => {
      // Static require.resolve keeps fontkit in serverless traces while dynamic ESM import avoids CJS ERR_REQUIRE_ESM on Vercel.
      const resolved = require.resolve("fontkit");
      const loaded = await runtimeImport(pathToFileURL(resolved).href);
      return (typeof loaded?.create === "function" ? loaded : loaded?.default || loaded) as FontkitModule;
    })();
    fontkitModulePromise.catch(() => {
      fontkitModulePromise = null;
    });
  }
  return fontkitModulePromise;
}

function createFace(fontkit: FontkitModule, bytes: Uint8Array) {
  const face = fontkit.create(Buffer.from(bytes));
  if (!("layout" in face)) throw new Error("Payslip fonts must be individual TrueType faces");
  return face;
}

// pdf-lib expects streaming subsets; upstream Fontkit encodes them synchronously.
function createPdfFontkit(fontkit: FontkitModule) {
  return {
    create(bytes: Uint8Array) {
      const face = createFace(fontkit, bytes), createSubset = face.createSubset.bind(face);
      face.createSubset = () => {
        const subset = createSubset();
        return Object.assign(subset, { encodeStream: () => Readable.from([subset.encode()]) });
      };
      return face;
    },
  } as unknown as Parameters<PDFDocument["registerFontkit"]>[0];
}

function loadFace(fontkit: FontkitModule, name: string) {
  let cached = faceCache.get(name);
  if (!cached) {
    cached = readFile(join(process.cwd(), "assets", "fonts", `${name}.ttf`)).then(bytes => ({ bytes, face: createFace(fontkit, bytes) }));
    faceCache.set(name, cached);
    cached.catch(() => faceCache.delete(name));
  }
  return cached;
}

/** Embed only scripts present in this document; source font bytes are cached, PDF subsets are not shared. */
export async function createPayslipPdfText(pdf: PDFDocument, values: unknown) {
  const fontkit = await getFontkit();
  pdf.registerFontkit(createPdfFontkit(fontkit));
  const families = new Set(["NotoSans"]);
  for (const character of JSON.stringify(values)) {
    const code = character.codePointAt(0)!;
    const family = scriptFamilies.find(([from, to]) => code >= from && code <= to)?.[2];
    if (family) families.add(family);
  }
  type Face = { face: FontkitTypes.Font; pdfFont: PDFFont };
  const fonts: Record<PayslipFontWeight, Face[]> = { Regular: [], Bold: [] };
  for (const weight of ["Regular", "Bold"] as const) {
    for (const family of families) {
      const { bytes, face } = await loadFace(fontkit, `${family}-${weight}`);
      fonts[weight].push({ face, pdfFont: await pdf.embedFont(bytes, { subset: true }) });
    }
  }

  function runs(value: unknown, weight: PayslipFontWeight) {
    const result: Array<{ value: string; font: Face }> = [];
    for (const cluster of clusters(normalizePayslipPdfText(value))) {
      const points = Array.from(cluster, item => item.codePointAt(0)!);
      const font = fonts[weight].find(item => points.every(code => code === 0x200c || code === 0x200d || item.face.hasGlyphForCodePoint(code)));
      // Keep unsupported scripts explicit rather than silently replacing identity/address text with question marks.
      const rendered = font ? cluster : points.map(code => `[U+${code.toString(16).toUpperCase()}]`).join("");
      const selected = font || fonts[weight][0];
      const previous = result[result.length - 1];
      if (previous?.font === selected) previous.value += rendered;
      else result.push({ value: rendered, font: selected });
    }
    return result;
  }

  function width(value: unknown, weight: PayslipFontWeight, size: number) {
    return runs(value, weight).reduce((sum, run) => sum + run.font.face.layout(run.value).positions.reduce((total, position) => total + position.xAdvance, 0) * size / run.font.face.unitsPerEm, 0);
  }

  function fit(value: unknown, weight: PayslipFontWeight, size: number, maximumWidth: number) {
    const normalized = normalizePayslipPdfText(value);
    if (width(normalized, weight, size) <= maximumWidth) return normalized;
    const parts = clusters(normalized);
    let low = 0, high = parts.length;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if (width(`${parts.slice(0, middle).join("")}...`, weight, size) <= maximumWidth) low = middle;
      else high = middle - 1;
    }
    return low ? `${parts.slice(0, low).join("")}...` : "";
  }

  const pageFonts = new WeakMap<PDFPage, Map<PDFFont, PDFName>>();
  function draw(page: PDFPage, value: unknown, x: number, y: number, size: number, weight: PayslipFontWeight, color: Color) {
    let cursor = x;
    for (const run of runs(value, weight)) {
      const { face, pdfFont } = run.font;
      const shaped = face.layout(run.value), encoded = pdfFont.encodeText(run.value).asString();
      const keys = pageFonts.get(page) || new Map<PDFFont, PDFName>();
      pageFonts.set(page, keys);
      let key = keys.get(pdfFont);
      if (!key) { key = page.node.newFontDictionary(pdfFont.name, pdfFont.ref); keys.set(pdfFont, key); }
      const scale = size / face.unitsPerEm;
      // PDF standard text drawing omits OpenType mark offsets. Apply shaped glyph positions for Indic vowel/conjunct placement.
      const operators = [pushGraphicsState(), setFillingColor(color), beginText(), setFontAndSize(key, size),
        PDFOperator.of(PDFOperatorNames.BeginMarkedContentSequence, [PDFName.of("Span"), pdf.context.obj({ ActualText: PDFHexString.fromText(run.value) }).toString()])];
      let currentY = y;
      shaped.positions.forEach((position, index) => {
        operators.push(setTextMatrix(1, 0, 0, 1, cursor + position.xOffset * scale, currentY + position.yOffset * scale), showText(PDFHexString.of(encoded.slice(index * 4, index * 4 + 4))));
        cursor += position.xAdvance * scale;
        currentY += position.yAdvance * scale;
      });
      operators.push(PDFOperator.of(PDFOperatorNames.EndMarkedContent), endText(), popGraphicsState());
      page.pushOperators(...operators);
    }
  }
  return { fit, width, draw };
}
