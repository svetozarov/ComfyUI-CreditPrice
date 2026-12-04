// Credit Price — smoke test for a live ComfyUI.
//
// How to run (after a ComfyUI update, before publishing a new version):
//   1. Open ComfyUI in the browser, open a NEW empty workflow tab.
//   2. Press F12 → Console, paste this whole file, press Enter.
//   3. Wait for the summary table (about 20 seconds). Close the tab without saving.
//
// What it does: puts every priced Partner Node on the canvas, reads each price
// badge with the plugin on and off, and checks that the money values match
// credits / 211 × exchange rate for the first and second currency.
// Classic canvas and Nodes 2.0 are checked, whichever mode is active.
(async () => {
  const app = window.comfyAPI?.app?.app;
  const LG = window.LiteGraph;
  if (!app || !LG) return console.error("Credit Price smoke: ComfyUI app not found");
  const st = app.extensionManager.setting;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const nums = (s) => (s.match(/\d[\d,]*(?:\.\d+)?/g) || []).map((x) => Number(x.replace(/,/g, "")));
  const close = (a, b) => Math.abs(a - b) <= Math.max(0.0051, Math.abs(b) * 0.05);

  if (app.graph._nodes.length) {
    return console.error("Credit Price smoke: open an EMPTY workflow tab first");
  }
  const cfg = {
    perUsd: Number(st.get("CreditPrice.CreditsPerUsd")) || 211,
    c: [
      st.get("CreditPrice.ShowCurrency1") && st.get("CreditPrice.Currency1"),
      st.get("CreditPrice.ShowCurrency2") && st.get("CreditPrice.Currency2"),
    ].filter(Boolean),
  };
  const rates = JSON.parse(localStorage.getItem("CreditPrice.rates") || "{}").rates || {};
  const rateOf = (code) => (code === "USD" ? 1 : rates[code]);
  if (new Intl.NumberFormat().format(1234.5) !== "1,234.5") {
    console.warn("Credit Price smoke: this checker reads numbers in en-US format only; " +
      "unit tests cover other browser languages");
  }

  const defs = await fetch("/object_info").then((r) => r.json());
  const types = Object.keys(defs).filter((k) => defs[k].price_badge);
  const nodes = types.map((t, i) => {
    const n = LG.createNode(t);
    n.pos = [(i % 20) * 500, Math.floor(i / 20) * 600];
    app.graph.add(n);
    return n;
  });

  const vue = !!st.get("Comfy.VueNodes.Enabled");
  const ctx = document.createElement("canvas").getContext("2d");
  const readCanvas = (n) => {
    const out = [];
    const px = new Proxy(ctx, {
      get(t, k) {
        const v = t[k];
        if (k === "fillText") return (s, ...a) => { out.push(String(s)); return v.call(t, s, ...a); };
        return typeof v === "function" ? (...a) => v.apply(t, a) : v;
      },
      set(t, k, v) { t[k] = v; return true; },
    });
    n.drawBadges(px);
    return out.filter((s) => /credits|Free|\[DEPR\]|^~?\$|₽|€|֏/.test(s));
  };
  const readVue = (n) => {
    const req = document.querySelector(`[data-node-id="${n.id}"] [data-testid="credit-badge-required"]`);
    return req ? [`${req.textContent} ${req.nextElementSibling?.textContent ?? ""}`.trim()] : [];
  };
  const read = vue ? readVue : readCanvas;

  nodes.forEach(read);
  await wait(5000);
  const conv = nodes.map(read);
  await st.set("CreditPrice.Enabled", false);
  await wait(1500);
  const raw = nodes.map(read);
  await st.set("CreditPrice.Enabled", true);

  const bad = [];
  let priced = 0, ok = 0, untouched = 0;
  nodes.forEach((n, i) => {
    raw[i].forEach((r, j) => {
      const c = conv[i][j] ?? "";
      const m = r.match(/^(~?)(.*?\d.*?)\s+credits(.*)$/);
      if (!m) { (r === c ? untouched++ : bad.push({ type: n.type, why: "non-price text changed", r, c })); return; }
      priced++;
      const head = `${m[1]}${m[2]} credits ≈ `;
      if (!c.startsWith(head) || !c.endsWith(m[3])) { bad.push({ type: n.type, why: "not converted", r, c }); return; }
      const parts = c.slice(head.length, c.length - m[3].length).split(" · ");
      const base = nums(m[2]);
      const good = parts.length === cfg.c.length && cfg.c.every((code, k) => {
        const v = nums(parts[k]);
        return v.length === base.length && base.every((b, q) => close(v[q], (b / cfg.perUsd) * rateOf(code)));
      });
      good ? ok++ : bad.push({ type: n.type, why: "wrong value", r, c });
    });
  });

  console.log(`Credit Price smoke (${vue ? "Nodes 2.0" : "classic canvas"}, ` +
    `frontend ${window.__COMFYUI_FRONTEND_VERSION__ ?? "?"})`);
  console.table({ nodes: nodes.length, priced, ok, untouched, problems: bad.length });
  if (bad.length) console.table(bad.slice(0, 30));
  else console.log("All price badges converted correctly.");
})();
