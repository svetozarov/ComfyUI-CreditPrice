// Pre-release check: looks for text that the Comfy Registry scanner reads as
// network or code-execution calls, in every file that goes into the package.
// Run from the plugin folder:  node tests/scan_check.mjs
import fs from "node:fs";
import path from "node:path";

// Patterns are assembled from pieces so that this file does not match itself.
const dot = ".", open = "(";
const patterns = [
  dot + "bi" + "nd" + open, "soc" + "ket", "ev" + "al" + open, "ex" + "ec" + open,
  "sub" + "process", dot + "con" + "nect" + open, dot + "lis" + "ten" + open,
].map((p) => p.toLowerCase());

const skip = new Set([".git", "node_modules"]);
const hits = [];
const walk = (dir) => {
  for (const name of fs.readdirSync(dir)) {
    if (skip.has(name)) continue;
    const full = path.join(dir, name);
    if (fs.statSync(full).isDirectory()) { walk(full); continue; }
    if (/\.(png|jpe?g|gif|zip)$/i.test(name)) continue;
    fs.readFileSync(full, "utf8").split(/\r?\n/).forEach((line, i) => {
      const low = line.toLowerCase();
      for (const p of patterns) if (low.includes(p)) hits.push(`${path.relative(".", full)}:${i + 1}  ${line.trim()}`);
    });
  }
};
walk(".");
if (hits.length) { console.log("Scanner-sensitive text found:\n" + hits.join("\n")); process.exit(1); }
console.log("No scanner-sensitive text found.");
