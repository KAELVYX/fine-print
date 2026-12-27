// node facts.mjs  - scores the exported model on the 102 test contracts, exactly as the browser runs it,
// and writes the record and the real misses shown on the page.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
const here = existsSync(new URL("../reader.js", import.meta.url)) ? "../" : "../site/", at = f => new URL(here + f, import.meta.url);
const { Reader } = await import(at("reader.js")), { CLAUSES } = await import(at("clauses.js"));
const bin = readFileSync(at("reader.bin")), reader = new Reader(JSON.parse(readFileSync(at("reader.json"))), bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength));
if (!isMainThread) { parentPort.postMessage(workerData.map(t => reader.read(t))); process.exit(); }
const { labels, rows } = JSON.parse(readFileSync("/tmp/clauses.json")), by = new Map();
for (const [text, marks, test, doc] of rows) if (test) { if (!by.has(doc)) by.set(doc, []); by.get(doc).push({ text, marks: new Set(marks.map(m => (typeof m === "number" ? m : labels.indexOf(m)))) }); }

// four threads share the reading
const all = [...by.values()].flat(), part = Math.ceil(all.length / 4);
await Promise.all([0, 1, 2, 3].map(n => new Promise((ok, no) => {
  const mine = all.slice(n * part, (n + 1) * part), w = new Worker(new URL(import.meta.url), { workerData: mine.map(s => s.text) });
  w.on("message", p => { p.forEach((v, i) => { mine[i].p = v; }); ok(); }); w.on("error", no);
})));

const kinds = labels.map(id => ({ id, found: 0, of: 0 })), misses = []; let quiet = 0, clear = 0, lines = 0;
for (const doc of by.values()) {
  const p = doc.map(s => s.p); lines += doc.length;
  labels.forEach((id, k) => {
    let best = 0; for (let i = 1; i < doc.length; i++) if (p[i][k] > p[best][k]) best = i;
    const heard = p[best][k] >= reader.bars[k];
    if (!doc.some(s => s.marks.has(k))) { quiet++; clear += !heard; return; }
    kinds[k].of++; if (heard && doc[best].marks.has(k)) { kinds[k].found++; return; }
    // a miss worth showing: a line the lawyers marked that never got near its bar, short, whole and naming nobody
    doc.forEach((s, i) => { if (s.marks.has(k) && p[i][k] < reader.bars[k]) misses.push({ kind: id, text: s.text, p: p[i][k] }); });
  });
}
const sum = f => kinds.reduce((t, k) => t + k[f], 0), found = sum("found"), of = sum("of");
console.log(`${by.size} contracts, ${lines} sentences: found ${found} of ${of} (${(100 * found / of).toFixed(1)}%), quiet on ${clear} of ${quiet} (${(100 * clear / quiet).toFixed(1)}%)`);
const plain = misses.filter(m => m.text.length > 50 && m.text.length < 190 && /^[A-Z].*\.$/.test(m.text) && !/[\[\]*_]|\.\.\.|[A-Z]{3}/.test(m.text) && (m.text.match(/(?<=[a-z,] )[A-Z][a-z]+/g) || []).every(w => /^(Agreement|Party|Parties|Term|Section|Territory|Products?|Company|Licensee|Licensor|Distributor|Supplier|Customer|Franchisee|Services?|Exhibit|Article|Affiliates?)$/.test(w)));
if (process.argv.includes("--all")) plain.forEach(m => console.log(m.p.toFixed(2), m.kind, "|", m.text));
const pick = ["ends", "walk_away", "ip_goes"].map(k => plain.filter(m => m.kind === k).sort((a, b) => a.text.length - b.text.length)[0]).filter(Boolean).map(({ kind, text }) => ({ kind, text })); // three that are easy to follow
writeFileSync(at("facts.json"), JSON.stringify({
  lead: `${by.size} real contracts were kept out of training. Lawyers had marked these kinds of clause in them. This is how often the model's top line was one that the lawyers marked too: ${found} of ${of} in all.`,
  contracts: by.size, lines, found, of, clear, quiet, kinds: kinds.map(k => k), misses: pick,
}));
