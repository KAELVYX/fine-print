// Turns a contract into paragraphs, sentences and words.

const ABBR = /(?:\b(?:Inc|Corp|Ltd|Co|No|Nos|Sec|Art|Mr|Mrs|Ms|Dr|vs|St|Ave|U\.S|e\.g|i\.e|etc|approx|al|Jr|Sr|Exh|Para|cf)|\b[A-Z]|\b\d+)\.$/;

const NAMED = /^(?:\d+\.?|(?:article|section)\s+\w+\.?)\s+[A-Z][\w&,'\u2019/() -]{2,50}$/i; // "4. Liability", a heading with nothing after it

/** Cut a paragraph into sentences, by the same rules as model/split.py. */
export function sentences(text) {
  const out = []; let start = 0;
  for (const m of text.matchAll(/[.;:?!]["')\u201d\u2019]*\s+/g)) {
    const end = m.index + m[0].length, mark = text[m.index], next = text[end] || "";
    if (mark === "." && (ABBR.test(text.slice(start, m.index + 1).slice(-12)) || !/[A-Z("\u201c0-9[]/.test(next))) continue;
    if (mark === ":" && end - start < 260) continue;
    if (mark === ";" && end - start < 90) continue;
    out.push(text.slice(start, end)); start = end;
  }
  if (start < text.length) out.push(text.slice(start));
  const final = [];
  for (let s of out) { // very long ones are cut at commas, so each piece fits the model
    while (s.trim().split(/\s+/).length > 75) {
      const ends = [...s.matchAll(/\S+\s*/g)].map(m => m.index + m[0].length), lo = ends[34], hi = ends[69];
      const cuts = [...s.matchAll(/[,;]\s+|\)\s+/g)].map(m => m.index + m[0].length).filter(e => e > lo && e <= hi), cut = cuts.length ? Math.max(...cuts) : hi;
      final.push(s.slice(0, cut)); s = s.slice(cut);
    }
    if (s.trim()) final.push(s);
  }
  return final.map(s => s.trim());
}

export function parse(text) {
  const raw = text.replace(/\r/g, "").replace(/\u00a0/g, " ").split(/\n+/).map(s => s.replace(/\s+/g, " ").trim()).filter(Boolean);
  const paragraphs = [], list = [];
  raw.forEach((t, i) => {
    const caps = t === t.toUpperCase() && /[A-Z]{3}/.test(t) && t.length < 70 && !/[.;]$/.test(t);
    const kind = i === 0 && t.length < 90 ? "title" : caps || NAMED.test(t) ? "head" : "text";
    const words = [];
    if (kind === "text") for (const s of sentences(t)) { const id = list.length; list.push({ text: s, para: paragraphs.length }); for (const w of s.split(" ")) words.push({ t: w, s: id }); }
    else for (const w of t.split(" ")) words.push({ t: w, s: -1 });
    paragraphs.push({ kind, words, text: t });
  });
  return { paragraphs, sentences: list };
}
