// Credit Price — adds the money value next to Partner Node credit badges.
//
// ComfyUI shows Partner (API) node prices in credits: "90.5 credits/Run".
// This extension rewrites only the badge text at draw time:
//   "90.5 credits/Run"  ->  "90.5 credits ≈ $0.43 · ₽35.62/Run"
// The unit after the number (/Run, /second, per 1K tokens…) is kept as is.
// The original price logic is untouched; we only convert the number we see.

import { app } from "../../scripts/app.js";

const EXT = "CreditPrice";
const S = {
  enabled: `${EXT}.Enabled`,
  mode: `${EXT}.Mode`,
  currency1: `${EXT}.Currency1`,
  currency2: `${EXT}.Currency2`,
  show1: `${EXT}.ShowCurrency1`,
  show2: `${EXT}.ShowCurrency2`,
  rateSource: `${EXT}.RateSource`,
  manualRates: `${EXT}.ManualRates`,
  creditsPerUsd: `${EXT}.CreditsPerUsd`,
};

const CURRENCIES = [
  "USD", "RUB", "EUR", "AMD", "GBP", "CNY", "JPY", "KZT", "GEL",
  "UAH", "BYN", "TRY", "AED", "INR", "CHF", "CAD", "AUD", "PLN",
];

const MODE_BOTH = "Credits + currency";
const MODE_MONEY = "Currency only";
const RATE_AUTO = "Automatic (daily)";
const RATE_MANUAL = "Manual";

const RATE_URL = "https://open.er-api.com/v6/latest/USD";
const RATE_CACHE_KEY = "CreditPrice.rates";
const RATE_TTL_MS = 12 * 60 * 60 * 1000;

// ---------------------------------------------------------------- settings

function setting(id) {
  return app.extensionManager?.setting?.get(id);
}

function redraw() {
  textCache.clear();
  app.canvas?.setDirty(true, true);
  refreshDomBadges();
}

// ---------------------------------------------------------- exchange rates

let rates = loadCachedRates();

function loadCachedRates() {
  try {
    const raw = JSON.parse(localStorage.getItem(RATE_CACHE_KEY) || "null");
    if (raw && raw.rates && typeof raw.time === "number") return raw;
  } catch (_) { /* ignore broken cache */ }
  return null;
}

async function refreshRates(force = false) {
  if (!force && rates && Date.now() - rates.time < RATE_TTL_MS) return;
  try {
    const res = await fetch(RATE_URL, { cache: "no-store" });
    const data = await res.json();
    if (data?.result !== "success" || !data.rates) throw new Error("bad payload");
    rates = { time: Date.now(), rates: data.rates };
    localStorage.setItem(RATE_CACHE_KEY, JSON.stringify(rates));
    redraw();
  } catch (err) {
    console.warn(`[${EXT}] exchange rate update failed, using cached/manual rate`, err);
  }
}

// Manual rates are typed as "RUB=78.5, EUR=0.86" (units per 1 USD).
function manualRates() {
  const out = {};
  const raw = String(setting(S.manualRates) || "");
  for (const m of raw.matchAll(/([A-Za-z]{3})\s*[=:]\s*([\d.,]+)/g)) {
    const v = Number(m[2].replace(",", "."));
    if (v > 0) out[m[1].toUpperCase()] = v;
  }
  return out;
}

// Units of a currency per 1 USD, or null if unknown.
function ratePerUsd(code) {
  if (code === "USD") return 1;
  const manual = manualRates()[code] ?? null;
  if (setting(S.rateSource) === RATE_MANUAL) return manual;
  const auto = rates?.rates?.[code];
  return auto > 0 ? auto : manual;
}

// The switched-on currencies (0, 1 or 2) that have a known rate.
function activeCurrencies() {
  const codes = [
    setting(S.show1) && setting(S.currency1),
    setting(S.show2) && setting(S.currency2),
  ].filter(Boolean);
  return [...new Set(codes)]
    .map((code) => ({ code, rate: ratePerUsd(code) }))
    .filter((c) => c.rate);
}

// -------------------------------------------------------- number handling

// The frontend formats credits with the browser's default locale, so we
// read numbers back with the same separators.
const parts = new Intl.NumberFormat().formatToParts(12345.6);
const GROUP = parts.find((p) => p.type === "group")?.value ?? ",";
const DECIMAL = parts.find((p) => p.type === "decimal")?.value ?? ".";
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const NUMBER_RE = new RegExp(`\\d(?:[\\d${esc(GROUP)}]*\\d)?(?:${esc(DECIMAL)}\\d+)?`, "g");

function parseLocaleNumber(s) {
  return Number(s.split(GROUP).join("").replace(DECIMAL, "."));
}

function formatMoney(value, code) {
  const opts = { style: "currency", currency: code, currencyDisplay: "narrowSymbol" };
  const abs = Math.abs(value);
  if (abs === 0) {
    opts.maximumFractionDigits = 0;
  } else if (abs < 1) {
    opts.maximumSignificantDigits = 2;
  } else if (abs < 100) {
    opts.minimumFractionDigits = 2;
    opts.maximumFractionDigits = 2;
  } else {
    opts.maximumFractionDigits = 0;
  }
  try {
    return new Intl.NumberFormat(undefined, opts).format(value);
  } catch (_) {
    return `${value.toFixed(2)} ${code}`;
  }
}

// ------------------------------------------------------ badge text rewrite

const CREDITS_RE = /^(~?)(.*?\d.*?)\s+credits(?=$|[\s/])/;
const textCache = new Map();

// Splits "~1.2-6 credits per 1K tokens" into its pieces and converts the
// numbers into every chosen currency:
//   { tilde: "~", money: "$0.0057-$0.028 · ₽0.45-₽2.21", rest: " per 1K tokens" }
// Returns null when the text is not a credit price or no rate is known.
function convertParts(text) {
  const m = text.match(CREDITS_RE);
  const currencies = activeCurrencies();
  if (!m || !currencies.length) return null;
  const [whole, tilde, numbers] = m;
  const creditsPerUsd = Number(setting(S.creditsPerUsd)) || 211;
  const money = currencies
    .map(({ code, rate }) => numbers.replace(NUMBER_RE, (n) =>
      formatMoney((parseLocaleNumber(n) / creditsPerUsd) * rate, code)))
    .join(" · ");
  return { whole, tilde, money, rest: text.slice(whole.length) };
}

function convertText(text) {
  if (typeof text !== "string" || !text.includes(" credits")) return text;
  if (!setting(S.enabled)) return text;
  const hit = textCache.get(text);
  if (hit !== undefined) return hit;

  const p = convertParts(text);
  const out = !p ? text
    : setting(S.mode) === MODE_MONEY
      ? `${p.tilde}${p.money}${p.rest}`
      : `${p.whole} ≈ ${p.money}${p.rest}`;
  textCache.set(text, out);
  return out;
}

// ------------------------------------------------- classic canvas (LiteGraph)

// Badges are drawn by LGraphNode.prototype.drawBadges with ctx.measureText
// (width) and ctx.fillText (text). We hand drawBadges a thin wrapper around
// the real context that rewrites the text in exactly those two calls, so the
// badge is sized and drawn for the new text. Nothing else is affected.
function wrapContext(ctx) {
  return new Proxy(ctx, {
    get(target, key) {
      if (key === "fillText" || key === "strokeText") {
        return (t, ...rest) => target[key](convertText(t), ...rest);
      }
      if (key === "measureText") {
        return (t) => target.measureText(convertText(t));
      }
      const v = target[key];
      return typeof v === "function" ? v.bind(target) : v;
    },
    set(target, key, value) {
      target[key] = value;
      return true;
    },
  });
}

function patchCanvasBadges() {
  const proto = globalThis.LiteGraph?.LGraphNode?.prototype;
  if (!proto || typeof proto.drawBadges !== "function") {
    console.warn(`[${EXT}] drawBadges not found; canvas badges stay unchanged`);
    return;
  }
  if (proto.drawBadges.__creditPrice) return;
  const original = proto.drawBadges;
  const patched = function (ctx, ...args) {
    const isPriced = this.constructor?.nodeData?.api_node || this.isSubgraphNode?.();
    if (!isPriced || !setting(S.enabled)) return original.call(this, ctx, ...args);
    return original.call(this, wrapContext(ctx), ...args);
  };
  patched.__creditPrice = true;
  proto.drawBadges = patched;
}

// ------------------------------------------------- Vue nodes (Nodes 2.0) DOM

// In the Vue node mode the badge is HTML made of two parts:
//   <span data-testid="credit-badge-required">…<span>90.5</span></span>
//   <span data-testid="credit-badge-rest"><span>credits/Run</span></span>
// We rewrite the text inside those two spans only and remember the original
// text, so the badge can be re-converted when the price or settings change.
const REQUIRED = '[data-testid="credit-badge-required"]';
const REST = '[data-testid="credit-badge-rest"]';
const ORIGINAL = new WeakMap();

function firstText(el) {
  return document.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode();
}

function sourceOf(textNode) {
  const known = ORIGINAL.get(textNode);
  return known && known.out === textNode.nodeValue ? known.src : textNode.nodeValue;
}

function write(textNode, src, out) {
  ORIGINAL.set(textNode, { src, out });
  if (textNode.nodeValue !== out) textNode.nodeValue = out;
}

function processBadge(required) {
  const rest = required.nextElementSibling;
  if (!rest?.matches(REST)) return;
  const numNode = firstText(required);
  const restNode = firstText(rest);
  if (!numNode || !restNode) return;

  const numSrc = sourceOf(numNode);
  const restSrc = sourceOf(restNode);
  let numOut = numSrc;
  let restOut = restSrc;
  if (setting(S.enabled) && /^credits\b/.test(restSrc)) {
    const p = convertParts(`${numSrc} ${restSrc}`);
    if (p) {
      if (setting(S.mode) === MODE_MONEY) {
        numOut = `${p.tilde}${p.money}`;
        restOut = p.rest.trimStart();
      } else {
        restOut = `credits ≈ ${p.money}${p.rest}`;
      }
    }
  }
  write(numNode, numSrc, numOut);
  write(restNode, restSrc, restOut);
}

function refreshDomBadges() {
  document.querySelectorAll(REQUIRED).forEach(processBadge);
}

function watchDom() {
  const pending = new Set();
  let scheduled = false;
  const flush = () => {
    scheduled = false;
    pending.forEach(processBadge);
    pending.clear();
  };
  const queue = (el) => {
    if (!el) return;
    pending.add(el);
    if (!scheduled) {
      scheduled = true;
      requestAnimationFrame(flush);
    }
  };
  const observer = new MutationObserver((records) => {
    for (const r of records) {
      const target = r.type === "characterData" ? r.target.parentElement : r.target;
      const badge = target?.closest?.('[data-testid^="credit-badge"]');
      if (badge) queue(badge.matches(REQUIRED) ? badge : badge.previousElementSibling);
      for (const added of r.addedNodes) {
        if (added.nodeType !== Node.ELEMENT_NODE) continue;
        if (added.matches(REQUIRED)) queue(added);
        added.querySelectorAll(REQUIRED).forEach(queue);
      }
    }
  });
  observer.observe(document.body, { childList: true, subtree: true, characterData: true });
}

// ------------------------------------------------------------- registration

app.registerExtension({
  name: "svetozarov.CreditPrice",
  settings: [
    // ComfyUI lists settings bottom-up, so they are declared in reverse.
    {
      id: S.creditsPerUsd,
      category: ["Credit Price", "Currency", "CreditsPerUsd"],
      name: "Credits per 1 USD (Comfy rate)",
      tooltip: "Comfy's fixed rate is 211 credits = $1. Change only if Comfy changes it.",
      type: "number",
      attrs: { min: 1, step: 1 },
      defaultValue: 211,
      onChange: redraw,
    },
    {
      id: S.manualRates,
      category: ["Credit Price", "Currency", "ManualRates"],
      name: "Manual rates per 1 USD, e.g. RUB=78.5, EUR=0.86",
      tooltip: "Used in Manual mode, and as a fallback when the automatic rate is unavailable.",
      type: "text",
      defaultValue: "",
      onChange: redraw,
    },
    {
      id: S.rateSource,
      category: ["Credit Price", "Currency", "RateSource"],
      name: "Exchange rates",
      tooltip: "Automatic: current rates from open.er-api.com, refreshed every 12 hours. Manual: the rates below.",
      type: "combo",
      options: [RATE_AUTO, RATE_MANUAL],
      defaultValue: RATE_AUTO,
      onChange: () => { refreshRates(true); redraw(); },
    },
    {
      id: S.currency2,
      category: ["Credit Price", "Currency", "Code2"],
      name: "Second currency",
      type: "combo",
      options: CURRENCIES,
      defaultValue: "RUB",
      onChange: () => { refreshRates(); redraw(); },
    },
    {
      id: S.show2,
      category: ["Credit Price", "Currency", "Show2"],
      name: "Show second currency",
      type: "boolean",
      defaultValue: true,
      onChange: redraw,
    },
    {
      id: S.currency1,
      category: ["Credit Price", "Currency", "Code1"],
      name: "First currency",
      type: "combo",
      options: CURRENCIES,
      defaultValue: "USD",
      onChange: () => { refreshRates(); redraw(); },
    },
    {
      id: S.show1,
      category: ["Credit Price", "Currency", "Show1"],
      name: "Show first currency",
      type: "boolean",
      defaultValue: true,
      onChange: redraw,
    },
    {
      id: S.mode,
      category: ["Credit Price", "Display", "Mode"],
      name: "What to show on the price badge",
      type: "combo",
      options: [MODE_BOTH, MODE_MONEY],
      defaultValue: MODE_BOTH,
      onChange: redraw,
    },
    {
      id: S.enabled,
      category: ["Credit Price", "Display", "Enabled"],
      name: "Show money value next to credit prices",
      type: "boolean",
      defaultValue: true,
      onChange: redraw,
    },
  ],
  async setup() {
    patchCanvasBadges();
    watchDom();
    refreshRates();
    setInterval(() => refreshRates(), RATE_TTL_MS);
    redraw();
  },
});
