// node check.mjs  - proves the browser model matches Python, reads the sample contract, and answers questions about it.
import { readFileSync } from "node:fs";
import { Reader } from "./reader.js";
import { parse, sentences } from "./doc.js";
import { CLAUSES, figure } from "./clauses.js";
import { Finder } from "./ask.js";

const file = f => readFileSync(new URL(f, import.meta.url));
const bin = file("reader.bin"), reader = new Reader(JSON.parse(file("reader.json")), bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength));
let bad = 0;
const ok = (pass, what) => { console.log((pass ? "ok    " : "FAIL  ") + what); if (!pass) bad++; };

// 1. same answers as Python
let gap = 0;
for (const { text, p } of JSON.parse(file("model/probe.json"))) reader.read(text).forEach((v, i) => { gap = Math.max(gap, Math.abs(v - p[i])); });
ok(gap < 0.08, `matches the full-precision Python model (largest gap ${gap.toFixed(4)}, from 8-bit weights)`);
ok(reader.labels.every(l => CLAUSES[l]) && reader.labels.length === Object.keys(CLAUSES).length, `every one of its ${reader.labels.length} kinds of clause has plain words to go with it`);

// 2. sentences are cut the way the training data was
ok(sentences('Payable to Acme Corp. within ten (10) days. Late sums bear interest at 1.5% per month.').length === 2, "doesn't stop at \"Corp.\" or \"1.5%\"");

// 3. the sample contract
const doc = parse(file("sample.txt").toString()), t0 = performance.now(), chances = doc.sentences.map(s => reader.read(s.text)), ms = performance.now() - t0;
const kindOf = p => { let best = -1; p.forEach((v, k) => { if (v >= reader.bars[k] && (best < 0 || v - reader.bars[k] > p[best] - reader.bars[best])) best = k; }); return reader.labels[best]; };
const line = n => doc.sentences.findIndex(s => s.text.startsWith(n + " "));
for (const [n, kind, fig] of [["3.2", "exclusive"], ["3.3", "minimum", "120 pounds"], ["4.5", "share", "3%"], ["5.1", "ends", "5 years"], ["5.2", "renewal", "180 days"], ["6.1", "walk_away", "30 days"], ["6.3", "penalty"], ["6.5", "after", "6 months"], ["7.1", "warranty", "90 days"], ["8.1", "ip_goes"], ["8.2", "forever"], ["9.1", "non_compete", "2 years"], ["9.2", "no_poach"], ["9.3", "hush"], ["10.1", "cap", "$500"], ["10.5", "no_sue"], ["11.2", "audit", "24 hours"], ["11.4", "insurance", "$1,000,000"], ["12.1", "no_transfer"], ["12.3", "takeover"], ["12.4", "first_refusal"], ["13.1", "law"]]) {
  const i = line(n), got = kindOf(chances[i]), f = figure(kind, doc.sentences[i].text);
  ok(got === kind && (!fig || f === fig), `${n} is "${CLAUSES[kind].name}"${fig ? `, ${fig}` : ""}${got === kind ? "" : ` (heard ${got || "nothing"}, ${chances[i][reader.labels.indexOf(kind)].toFixed(2)})`}${fig && f !== fig ? ` (figure ${f})` : ""}`);
}
for (const n of ["2.4", "3.5", "3.6", "4.6", "13.3", "13.6"]) ok(!kindOf(chances[line(n)]), `stays quiet on ${n}`);
console.log(`      ${doc.sentences.length} lines in ${ms.toFixed(0)} ms, ${(bin.length / 1e6).toFixed(2)} MB`);

// 4. questions: the answer has to be the right line of the contract
const finder = new Finder(reader, doc.sentences.map(s => s.text), chances);
const asks = file("questions.txt").toString().split("\n").filter(Boolean).map(l => l.split("|"));
let right = 0;
for (const [q, want] of asks) {
  const hit = finder.find(q), text = doc.sentences[hit.i].text, good = want === "-" ? !hit.sure : hit.sure && want.split(",").some(k => text.startsWith(k));
  right += good; if (!good && process.argv.includes("--misses")) console.log(`      "${q}" went to ${hit.sure ? text.slice(0, 80) : "no answer"}`);
}
ok(right / asks.length > 0.85, `questions: ${right} of ${asks.length} land on the right line, or on none when the contract doesn't say`);

console.log(bad ? `\n${bad} failed` : "\nAll good"); process.exit(bad ? 1 : 0);
