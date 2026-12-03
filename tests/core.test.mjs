// Unit tests for the pure conversion logic.
// Run: node --test P:\ComfyUI_NODES\nodes\ComfyUI-CreditPrice\tests
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  convertParts, formatMoney, numberFormatFor, parseManualRates, renderSplit, renderText,
} from "../js/core.js";

const USD = { code: "USD", rate: 1 };
const RUB = { code: "RUB", rate: 80 };
const base = (extra = {}) => ({
  currencies: [USD], creditsPerUsd: 211, mode: "both", locale: "en-US", ...extra,
});

// Formats a credit amount exactly like the ComfyUI frontend does.
const credits = (usd, locale) => {
  const raw = usd * 211;
  const dec = Math.round(raw * 10) / 10 % 1 !== 0 ? 1 : 0;
  return new Intl.NumberFormat(locale, { minimumFractionDigits: 0, maximumFractionDigits: dec })
    .format(raw);
};

test("plain price per run", () => {
  assert.equal(renderText("90.5 credits/Run", base()), "90.5 credits ≈ $0.43/Run");
});

test("unit is kept: per second, per minute, per 1K tokens, per image", () => {
  assert.equal(renderText("51.3 credits/second", base()), "51.3 credits ≈ $0.24/second");
  assert.equal(renderText("~1.5 credits/minute", base()), "~1.5 credits ≈ $0.0071/minute");
  assert.equal(renderText("10.6 credits/Image (1K)", base()), "10.6 credits ≈ $0.05/Image (1K)");
  assert.equal(
    renderText("~1.2-6 credits per 1K tokens", base()),
    "~1.2-6 credits ≈ $0.0057-$0.028 per 1K tokens",
  );
});

test("range, list and note", () => {
  assert.equal(renderText("~6.3-12.7 credits/Run", base()), "~6.3-12.7 credits ≈ $0.03-$0.06/Run");
  assert.equal(renderText("21.1/42.2 credits/Run", base()), "21.1/42.2 credits ≈ $0.10/$0.20/Run");
  assert.equal(
    renderText("63.3 credits/s (1080p-5K output)", base()),
    "63.3 credits ≈ $0.30/s (1080p-5K output)",
  );
  // numbers in the unit or note are never converted
  assert.equal(renderText("2.1 credits x images/Run", base()), "2.1 credits ≈ $0.01 x images/Run");
});

test("two currencies, money-only mode", () => {
  const o = base({ currencies: [USD, RUB] });
  assert.equal(renderText("90.5 credits/Run", o), "90.5 credits ≈ $0.43 · ₽34.31/Run");
  assert.equal(renderText("~6.3-12.7 credits/Run", { ...o, mode: "money" }),
    "~$0.03-$0.06 · ₽2.39-₽4.82/Run");
});

test("texts that are not prices stay untouched", () => {
  for (const t of ["Token-based", "Free", "Interpolation only", "~", "3 partner nodes",
    "Size too large for this frame count", "", "credits", "#12"]) {
    assert.equal(renderText(t, base()), t);
  }
  assert.equal(renderText(undefined, base()), undefined);
});

test("no currency or no rate: unchanged", () => {
  assert.equal(renderText("90.5 credits/Run", base({ currencies: [] })), "90.5 credits/Run");
  assert.equal(renderText("90.5 credits/Run", base({ currencies: [{ code: "RUB", rate: null }] })),
    "90.5 credits/Run");
});

test("already converted text is not converted twice", () => {
  const once = renderText("90.5 credits/Run", base());
  assert.equal(renderText(once, base()), once);
});

test("zero and large values", () => {
  assert.equal(renderText("0 credits/Run", base()), "0 credits ≈ $0/Run");
  assert.equal(renderText("21,100 credits/Run", base()), "21,100 credits ≈ $100/Run");
  assert.equal(renderText("1,055 credits/Run", base()), "1,055 credits ≈ $5.00/Run");
});

test("creditsPerUsd setting is respected, bad value falls back to 211", () => {
  assert.equal(renderText("100 credits/Run", base({ creditsPerUsd: 100 })), "100 credits ≈ $1.00/Run");
  assert.equal(renderText("211 credits/Run", base({ creditsPerUsd: 0 })), "211 credits ≈ $1.00/Run");
});

// Browser locales change how ComfyUI writes the credits themselves.
for (const locale of ["en-US", "ru-RU", "de-DE", "fr-FR", "en-IN", "hy-AM", "ja-JP", "ar-EG"]) {
  test(`numbers written in ${locale} are read back correctly`, () => {
    const nf = numberFormatFor(locale);
    for (const usd of [0.01, 0.0286, 0.43, 1.5, 5, 47.4, 123.45, 5000]) {
      const shown = credits(usd, locale);
      const matches = shown.match(nf.re);
      if (!matches) {
        // e.g. Arabic-Indic digits: the plugin must just leave the badge alone
        const text = `${shown} credits/Run`;
        assert.equal(renderText(text, base({ locale })), text);
        continue;
      }
      assert.equal(matches.length, 1, `${locale}: "${shown}" split into ${matches.length} numbers`);
      const back = nf.parse(matches[0]);
      const expected = Math.round(usd * 211 * 10) / 10;
      assert.ok(Math.abs(back - expected) < 0.051, `${locale}: "${shown}" -> ${back}, want ${expected}`);
    }
  });
}

test("ru-RU range with non-breaking group separator", () => {
  const o = base({ locale: "ru-RU" });
  const text = `~${credits(10, "ru-RU")}-${credits(20, "ru-RU")} credits/Run`;
  const p = convertParts(text, o);
  assert.ok(p, "parsed");
  assert.match(p.money, /^10[,.]00\s?\$-20[,.]00\s?\$$|^\$10[,.]00-\$20[,.]00$/);
});

test("Nodes 2.0 split badge", () => {
  assert.deepEqual(renderSplit("90.5", "credits/30 frames", base()),
    { num: "90.5", rest: "credits ≈ $0.43/30 frames" });
  assert.deepEqual(renderSplit("~1.2-6", "credits per 1K tokens", base({ mode: "money" })),
    { num: "~$0.0057-$0.028", rest: "per 1K tokens" });
  assert.deepEqual(renderSplit("90.5", "credits ≈ $0.43/Run", base()),
    { num: "90.5", rest: "credits ≈ $0.43/Run" });
  assert.deepEqual(renderSplit("Free", "", base()), { num: "Free", rest: "" });
  assert.deepEqual(renderSplit(null, "credits/Run", base()), { num: null, rest: "credits/Run" });
});

test("manual rates parsing", () => {
  assert.deepEqual(parseManualRates("RUB=78.5, EUR=0.86"), { RUB: 78.5, EUR: 0.86 });
  assert.deepEqual(parseManualRates("rub: 78,5; amd=390"), { RUB: 78.5, AMD: 390 });
  assert.deepEqual(parseManualRates("junk, RUB=-5, EUR=0"), {});
  assert.deepEqual(parseManualRates(undefined), {});
});

test("money formatting precision", () => {
  assert.equal(formatMoney(0.005687, "USD", "en-US"), "$0.0057");
  assert.equal(formatMoney(21 / 211, "USD", "en-US"), "$0.10");
  assert.equal(formatMoney(0.0943, "USD", "en-US"), "$0.094");
  assert.equal(formatMoney(12.345, "USD", "en-US"), "$12.35");
  assert.equal(formatMoney(1234.5, "USD", "en-US"), "$1,235");
  assert.equal(formatMoney(0.43, "XXX-bad", "en-US"), "0.43 XXX-bad");
});
