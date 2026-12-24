/** Decoded barcode or QR content, as far as the app can use it. */
export type ParsedScan =
  | { kind: "gtin"; gtin: string; raw: string; type: string }
  | { kind: "link"; url: string; raw: string; type: string }
  | { kind: "text"; text: string; raw: string; type: string }
  | { kind: "invalid"; raw: string; type: string };

const GTIN_LENGTHS = [8, 12, 13, 14];

const GS1_DIGITAL_LINK = /(?:^|[/?&=])01[/=](\d{8,14})(?=$|[/?&#])/;
const GS1_HUMAN_READABLE = /\(01\)(\d{8,14})/;
const GS1_ELEMENT = /^01(\d{14})(?:[\u001d].*)?$/;
const OFF_URL = /openfoodfacts\.org\/(?:product|produit|producto|produkt)\/(\d{8,14})/i;
const HTTP_URL = /^https?:\/\/\S+$/i;

/** GS1 mod-10 check digit: the last digit must match the weighted sum of the rest. */
export function isValidGtin(code: string): boolean {
  if (!GTIN_LENGTHS.includes(code.length) || !/^\d+$/.test(code)) return false;
  let sum = 0;
  for (let i = 0; i < code.length - 1; i++) {
    const weight = (code.length - 1 - i) % 2 === 1 ? 3 : 1;
    sum += Number(code[i]) * weight;
  }
  return (10 - (sum % 10)) % 10 === Number(code[code.length - 1]);
}

/** The same product may sit in the database under its UPC-A or its zero-padded EAN-13 form. */
export function gtinVariants(code: string): string[] {
  const base = code.trim();
  const out: string[] = [];
  const add = (value: string) => {
    if (isValidGtin(value) && !out.includes(value)) out.push(value);
  };
  add(base);
  if (base.length === 14) {
    // A GTIN-14 adds a packaging indicator before the 13-digit code.
    add(base.slice(1));
    if (base.startsWith("00")) add(base.slice(2));
  }
  if (base.length === 13 && base.startsWith("0")) add(base.slice(1));
  if (base.length === 12) add(`0${base}`);
  return out;
}

/** Expands an 8-digit UPC-E to its 12-digit UPC-A form; null when the digits cannot expand. */
export function expandUpcE(code: string): string | null {
  if (!/^\d{8}$/.test(code)) return null;
  const digits = code.split("").map(Number);
  const ns = digits[0];
  const x = digits.slice(1, 7);
  const check = digits[7];
  let body: number[];
  if (x[5] <= 2) {
    body = [ns, x[0], x[1], x[5], 0, 0, 0, 0, x[2], x[3], x[4]];
  } else if (x[5] === 3) {
    body = [ns, x[0], x[1], x[2], 0, 0, 0, 0, 0, x[3], x[4]];
  } else if (x[5] === 4) {
    body = [ns, x[0], x[1], x[2], x[3], 0, 0, 0, 0, 0, x[4]];
  } else {
    body = [ns, x[0], x[1], x[2], x[3], x[4], 0, 0, 0, 0, x[5]];
  }
  return `${body.join("")}${check}`;
}

/** Reads a GTIN from digits, a GS1 link/element or an Open Food Facts URL; other payloads stay text or link. */
export function parseScannedCode(data: string, type = ""): ParsedScan | null {
  // Some scanners prefix the payload with an AIM symbology identifier, e.g. "]C1".
  const raw = data.trim().replace(/^\][A-Za-z]\d/, "");
  if (!raw) return null;

  const gtinHit =
    raw.match(GS1_DIGITAL_LINK)?.[1] ??
    raw.match(GS1_HUMAN_READABLE)?.[1] ??
    raw.match(OFF_URL)?.[1] ??
    raw.match(GS1_ELEMENT)?.[1] ??
    (/^[\d\s-]+$/.test(raw) ? raw.replace(/[\s-]/g, "") : undefined);

  if (gtinHit && GTIN_LENGTHS.includes(gtinHit.length)) {
    if (isValidGtin(gtinHit)) return { kind: "gtin", gtin: gtinHit, raw, type };
    // UPC-E carries the check digit of its expanded UPC-A, not of an 8-digit EAN.
    if (gtinHit.length === 8) {
      const expanded = expandUpcE(gtinHit);
      if (expanded && isValidGtin(expanded)) {
        return { kind: "gtin", gtin: expanded, raw, type };
      }
    }
    return { kind: "invalid", raw, type };
  }

  if (HTTP_URL.test(raw)) return { kind: "link", url: raw, raw, type };
  return { kind: "text", text: raw, raw, type };
}
