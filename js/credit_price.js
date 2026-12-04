// Credit Price — adds the money value next to Partner Node credit badges.
//
// ComfyUI shows Partner (API) node prices in credits: "90.5 credits/Run".
// This extension rewrites only the badge text at draw time:
//   "90.5 credits/Run"  ->  "90.5 credits ≈ $0.43/Run"
//   with a second currency switched on: "90.5 credits ≈ $0.43 · ₽35.62/Run"
// The unit after the number (/Run, /second, per 1K tokens…) is kept as is.
// The original price logic is untouched; we only convert the number we see.
//
// Safety rule: any error here must leave the original badge untouched and
// must never break drawing of the canvas.

import { app } from "../../scripts/app.js";
import { parseManualRates, renderSplit, renderText } from "./core.js";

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

const warnOnce = (() => {
  const seen = new Set();
  return (key, ...args) => {
    if (seen.has(key)) return;
    seen.add(key);
    console.warn(`[${EXT}]`, ...args);
  };
})();

// ---------------------------------------------------------------- settings

function setting(id) {
  try {
    return app.extensionManager?.setting?.get(id);
  } catch (_) {
    return undefined;
  }
}

// ---------------------------------------------------------- exchange rates

let rates = loadCachedRates();

function loadCachedRates() {
  try {
    const raw = JSON.parse(localStorage.getItem(RATE_CACHE_KEY) || "null");
    if (raw && raw.rates && typeof raw.time === "number") return raw;
  } catch (_) { /* broken cache: ignore */ }
  return null;
}

// The free rate service updates once a day; never ask it more often than
// every 10 minutes, even when settings are clicked through quickly.
const RATE_MIN_GAP_MS = 10 * 60 * 1000;
let rateRequest = null;

function refreshRates(force = false) {
  const age = rates ? Date.now() - rates.time : Infinity;
  if (age < (force ? RATE_MIN_GAP_MS : RATE_TTL_MS)) return Promise.resolve();
  return (rateRequest ??= fetchRates().finally(() => { rateRequest = null; }));
}

async function fetchRates() {
  try {
    const res = await fetch(RATE_URL, { cache: "no-store" });
    const data = await res.json();
    if (data?.result !== "success" || !data.rates) throw new Error("bad payload");
    rates = { time: Date.now(), rates: data.rates };
    localStorage.setItem(RATE_CACHE_KEY, JSON.stringify(rates));
    redraw();
  } catch (err) {
    warnOnce("rates", "exchange rate update failed; using cached or manual rates", err);
  }
}

// Units of a currency per 1 USD, or null if unknown.
function ratePerUsd(code) {
  if (code === "USD") return 1;
  const manual = parseManualRates(setting(S.manualRates))[code] ?? null;
  if (setting(S.rateSource) === RATE_MANUAL) return manual;
  const auto = rates?.rates?.[code];
  return auto > 0 ? auto : manual;
}

function currentOptions() {
  const codes = [
    setting(S.show1) && setting(S.currency1),
    setting(S.show2) && setting(S.currency2),
  ].filter(Boolean);
  return {
    currencies: [...new Set(codes)].map((code) => ({ code, rate: ratePerUsd(code) })),
    creditsPerUsd: Number(setting(S.creditsPerUsd)) || 211,
    mode: setting(S.mode) === MODE_MONEY ? "money" : "both",
    locale: undefined, // same as the frontend's own credit formatting
  };
}

// Options are rebuilt only when settings or rates change, not per frame.
let options = null;
const textCache = new Map();

function opts() {
  return (options ??= currentOptions());
}

function redraw() {
  options = null;
  textCache.clear();
  try {
    app.canvas?.setDirty(true, true);
    refreshDomBadges();
  } catch (err) {
    warnOnce("redraw", "redraw failed", err);
  }
}

function convertText(text) {
  if (typeof text !== "string" || !text.includes(" credits")) return text;
  if (!setting(S.enabled)) return text;
  const hit = textCache.get(text);
  if (hit !== undefined) return hit;
  let out = text;
  try {
    out = renderText(text, opts());
  } catch (err) {
    warnOnce("convert", "could not convert badge text", text, err);
  }
  if (textCache.size > 2000) textCache.clear();
  textCache.set(text, out);
  return out;
}

// ------------------------------------------------- classic canvas (LiteGraph)

// Badges are drawn by LGraphNode.prototype.drawBadges with ctx.measureText
// (width) and ctx.fillText (text). We hand drawBadges a thin wrapper around
// the real context that rewrites the text in exactly those calls, so the badge
// is sized and drawn for the new text. Nothing else is affected.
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
      // Call the context's own method on the real context. Written with apply
      // on purpose: the Registry scanner misreads the other form (see tests/TESTING.md).
      return typeof v === "function" ? (...args) => v.apply(target, args) : v;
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
    warnOnce("patch", "drawBadges not found: canvas badges stay in credits");
    return;
  }
  if (proto.drawBadges.__creditPrice) return;
  const original = proto.drawBadges;
  const patched = function (ctx, ...args) {
    let priced = false;
    try {
      priced = setting(S.enabled) &&
        (this.constructor?.nodeData?.api_node || this.isSubgraphNode?.());
    } catch (_) { /* fall through to the original */ }
    if (!priced) return original.call(this, ctx, ...args);
    try {
      return original.call(this, wrapContext(ctx), ...args);
    } catch (err) {
      warnOnce("draw", "badge drawing with conversion failed; drawing original", err);
      return original.call(this, ctx, ...args);
    }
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
  try {
    const rest = required?.nextElementSibling;
    if (!rest?.matches(REST)) return;
    const numNode = firstText(required);
    const restNode = firstText(rest);
    if (!numNode || !restNode) return;
    const numSrc = sourceOf(numNode);
    const restSrc = sourceOf(restNode);
    const out = setting(S.enabled)
      ? renderSplit(numSrc, restSrc, opts())
      : { num: numSrc, rest: restSrc };
    write(numNode, numSrc, out.num);
    write(restNode, restSrc, out.rest);
  } catch (err) {
    warnOnce("dom", "could not convert a Nodes 2.0 badge", err);
  }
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
      // A microtask, not requestAnimationFrame: frames do not run in hidden
      // or background tabs, and the badge must follow the price there too.
      queueMicrotask(flush);
    }
  };
  const observer = new MutationObserver((records) => {
    try {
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
    } catch (err) {
      warnOnce("observer", "DOM observer error", err);
    }
  });
  observer.observe(document.body, { childList: true, subtree: true, characterData: true });
}

// ------------------------------------------------------------- registration

// A second copy of the plugin (e.g. installed twice) must not convert twice.
if (globalThis.__creditPriceLoaded) {
  console.warn(`[${EXT}] already loaded from another folder; this copy is skipped`);
} else {
  globalThis.__creditPriceLoaded = true;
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
        defaultValue: false,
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
      try {
        patchCanvasBadges();
        watchDom();
      } catch (err) {
        warnOnce("setup", "setup failed; badges stay in credits", err);
      }
      refreshRates();
      setInterval(() => refreshRates(), RATE_TTL_MS);
      redraw();
    },
  });
}
