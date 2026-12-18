// Usage: node fill.mjs <base rev> <source rev>
// After `gt generate`: rewrites each web catalog as <base rev>'s text plus the keys generate added,
// translated from <source rev>'s catalogs where the English message matches exactly. Keys generate
// dropped are removed from the text. Prints what it could not translate.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { icuToTree } from "./icu.mjs";
const tree = (v) => (typeof v === "string" && /[{}']/.test(v) ? icuToTree(v) : v);
const [baseRev, sourceRev] = process.argv.slice(2);
const dir = "apps/web/src/i18n/translations";
const show = (rev, file) => execFileSync("git", ["show", `${rev}:${file}`], { encoding: "utf8", maxBuffer: 1 << 28 });
const enNow = JSON.parse(readFileSync(`${dir}/en.json`, "utf8"));
const enBase = JSON.parse(show(baseRev, `${dir}/en.json`));
const enSource = JSON.parse(show(sourceRev, `${dir}/en.json`));
const bySourceEnglish = new Map(Object.entries(enSource).map(([k, v]) => [JSON.stringify(v), k]));
for (const [k, v] of Object.entries(enSource)) {
  const converted = JSON.stringify(tree(v));
  if (!bySourceEnglish.has(converted)) bySourceEnglish.set(converted, k);
}
const added = Object.keys(enNow).filter((k) => !(k in enBase));
const removed = Object.keys(enBase).filter((k) => !(k in enNow));
console.log(`added ${added.length}, removed ${removed.length}: ${removed.join(" ")}`);
for (const file of readdirSync(dir)) {
  const locale = file.replace(/\.json$/, "");
  const now = JSON.parse(readFileSync(`${dir}/${file}`, "utf8"));
  const source = JSON.parse(show(sourceRev, `${dir}/${file}`));
  let text = show(baseRev, `${dir}/${file}`);
  for (const k of removed) {
    const re = new RegExp(`\\n  ${JSON.stringify(k)}: [\\s\\S]*?(?=,\\n  "|\\n})`);
    const before = text;
    text = text.replace(re, "");
    if (text === before) throw new Error(`${file}: could not remove ${k}`);
  }
  text = text.replace(/,(\n})/, "$1").replace(/(\n  "[^\n]*?)(\n  ")/g, "$1$2");
  text = text.replace(/\s*}\s*$/, "");
  const missing = [];
  for (const k of added) {
    const sourceKey = bySourceEnglish.get(JSON.stringify(enNow[k]));
    let value = now[k];
    if (locale !== "en") {
      if (sourceKey !== undefined && sourceKey in source) value = tree(source[sourceKey]);
      else missing.push(`${k} ${JSON.stringify(enNow[k]).slice(0, 80)}`);
    }
    text += `,\n  ${JSON.stringify(k)}: ${JSON.stringify(value)}`;
  }
  text += "\n}\n";
  const parsed = JSON.parse(text);
  const want = Object.keys(now).sort().join();
  if (Object.keys(parsed).sort().join() !== want) throw new Error(`${file}: key set differs from generate's`);
  writeFileSync(`${dir}/${file}`, text);
  if (missing.length) console.log(`${locale}: untranslated\n  ${missing.join("\n  ")}`);
}
