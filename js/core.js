// Credit Price — pure text conversion. No ComfyUI imports, so it can be
// unit-tested in Node (see ../tests/core.test.mjs).
//
// Input is the badge text ComfyUI already produced, e.g.
//   "90.5 credits/Run", "~1.2-6 credits per 1K tokens", "51.3 credits/second"
// The frontend formats the credit numbers with the browser's default locale
// (Intl.NumberFormat without a locale), so they are read back the same way.

const CREDITS_RE = /^(~?)(.*?\d.*?)\s+credits(?=$|[\s/])/;
const MARK = "≈"; // our separator; its presence means "already converted"

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function numberFormatFor(locale) {
  const parts = new Intl.NumberFormat(locale).formatToParts(12345.6);
  const group = parts.find((p) => p.type === "group")?.value ?? ",";
  const decimal = parts.find((p) => p.type === "decimal")?.value ?? ".";
  // Spaces used as group separators vary (U+00A0, U+202F, U+0020): accept any.
  const groupClass = /\s/.test(group) ? "\\s\\u00a0\\u202f" : esc(group);
  const re = new RegExp(`\\d(?:[\\d${groupClass}]*\\d)?(?:${esc(decimal)}\\d+)?`, "g");
  const parse = (s) =>
    Number(s.replace(new RegExp(`[${groupClass}]`, "g"), "").replace(decimal, "."));
  return { group, decimal, re, parse };
}

// "RUB=78.5, EUR=0.86" -> { RUB: 78.5, EUR: 0.86 }. Unknown bits are ignored.
export function parseManualRates(raw) {
  const out = {};
  for (const m of String(raw ?? "").matchAll(/([A-Za-z]{3})\s*[=:]\s*(\d+(?:[.,]\d+)?)/g)) {
    const v = Number(m[2].replace(",", "."));
    if (v > 0) out[m[1].toUpperCase()] = v;
  }
  return out;
}

export function formatMoney(value, code, locale) {
  const opts = { style: "currency", currency: code, currencyDisplay: "narrowSymbol" };
  const abs = Math.abs(value);
  if (abs === 0) {
    opts.maximumFractionDigits = 0;
  } else if (abs < 0.095) {
    opts.maximumSignificantDigits = 2; // $0.0057, $0.014
  } else if (abs < 100) {            // $0.10 (not $0.1), $12.35
    opts.minimumFractionDigits = 2;
    opts.maximumFractionDigits = 2;
  } else {
    opts.maximumFractionDigits = 0;
  }
  try {
    return new Intl.NumberFormat(locale, opts).format(value);
  } catch (_) {
    return `${value.toFixed(2)} ${code}`;
  }
}

// opts: { currencies: [{ code, rate }], creditsPerUsd, locale }
// Returns { whole, tilde, money, rest } or null when nothing to convert.
export function convertParts(text, opts) {
  if (typeof text !== "string" || text.includes(MARK)) return null;
  const m = text.match(CREDITS_RE);
  const currencies = (opts.currencies ?? []).filter((c) => c && c.rate > 0);
  if (!m || !currencies.length) return null;
  const [whole, tilde, numbers] = m;
  const creditsPerUsd = opts.creditsPerUsd > 0 ? opts.creditsPerUsd : 211;
  const nf = numberFormatFor(opts.locale);
  const money = currencies
    .map(({ code, rate }) => numbers.replace(nf.re, (n) =>
      formatMoney((nf.parse(n) / creditsPerUsd) * rate, code, opts.locale)))
    .join(" · ");
  return { whole, tilde, money, rest: text.slice(whole.length) };
}

// Classic canvas: the whole badge is one string.
// opts.mode: "both" -> "90.5 credits ≈ $0.43/Run"; "money" -> "$0.43/Run"
export function renderText(text, opts) {
  const p = convertParts(text, opts);
  if (!p) return text;
  return opts.mode === "money"
    ? `${p.tilde}${p.money}${p.rest}`
    : `${p.whole} ${MARK} ${p.money}${p.rest}`;
}

// Nodes 2.0: number and label live in two elements ("90.5", "credits/Run").
export function renderSplit(num, rest, opts) {
  if (typeof num !== "string" || typeof rest !== "string" || !/^credits\b/.test(rest)) {
    return { num, rest };
  }
  const p = convertParts(`${num} ${rest}`, opts);
  if (!p) return { num, rest };
  return opts.mode === "money"
    ? { num: `${p.tilde}${p.money}`, rest: p.rest.trimStart() }
    : { num, rest: `credits ${MARK} ${p.money}${p.rest}` };
}
