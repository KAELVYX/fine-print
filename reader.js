// The reader: a two-layer transformer plus a memory of short phrases, written out by hand. No libraries.
// It takes one sentence of a contract and says which of 24 kinds of clause it holds, if any.
// model/net.py is the same network in Python, and check.mjs proves both agree.

export const words = t => (t.toLowerCase().replace(/\u2019/g, "'").replace(/'s/g, " s").match(/[a-z]+|\d+|[$%]/g) || []).map(w => (/^\d/.test(w) ? "0" : w));

export class Reader {
  constructor(info, buffer) {
    Object.assign(this, { L: info.layers, D: info.width, H: info.heads, F: info.hidden, T: info.longest, B: info.slots, labels: info.labels, bars: info.bars, size: buffer.byteLength, weights: info.weights });
    this.ids = new Map(info.words.split(" ").map((w, i) => [w, i]));
    this.w = {};
    for (const [name, { shape, at, int8 }] of Object.entries(info.index)) {
      const n = shape.reduce((a, b) => a * b, 1);
      if (!int8) { this.w[name] = new Float32Array(buffer, at, n); continue; }
      const [rows, cols] = shape, scale = new Float32Array(buffer, at, rows), q = new Int8Array(buffer, at + rows * 4, n), f = new Float32Array(n);
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) f[r * cols + c] = q[r * cols + c] * scale[r];
      this.w[name] = f;
    }
    this.E = this.w.emb.length / this.ids.size;
    // each word's vector is used the same way every time, so that first step can be done once per word and kept
    this.first = new Map();
  }

  static async load(base = "") {
    const [a, b] = await Promise.all([fetch(base + "reader.json"), fetch(base + "reader.bin")]);
    if (!a.ok || !b.ok) throw new Error("The model didn't load");
    return new Reader(await a.json(), await b.arrayBuffer());
  }

  start(id) {
    let v = this.first.get(id);
    if (!v) {
      const { w, E, D } = this; v = new Float32Array(D);
      for (let e = 0; e < E; e++) { const a = w.emb[id * E + e]; for (let k = 0; k < D; k++) v[k] += a * w.inp[e * D + k]; }
      this.first.set(id, v);
    }
    return v;
  }

  /** ids -> the odds of each kind of clause, and which words each kind looked at */
  run(ids) {
    const { w, L, D, H, F } = this, K = this.labels.length, d = D / H;
    ids = ids.slice(0, this.T); if (!ids.length) ids = [1];
    const n = ids.length;
    let x = new Float32Array(n * D);
    for (let i = 0; i < n; i++) { const v = this.start(ids[i]); for (let k = 0; k < D; k++) x[i * D + k] = v[k] + w.pos[i * D + k]; }
    for (let l = 0; l < L; l++) {
      // every word looks at every other word
      let h = norm(x, w["na" + l], w["ma" + l], D);
      const q = mul(h, w["q" + l], D, D), k = mul(h, w["k" + l], D, D), v = mul(h, w["v" + l], D, D), y = new Float32Array(n * D), a = new Float32Array(n);
      for (let c0 = 0; c0 < D; c0 += d) for (let i = 0; i < n; i++) {
        for (let j = 0; j < n; j++) { let s = 0; for (let c = c0; c < c0 + d; c++) s += q[i * D + c] * k[j * D + c]; a[j] = s / Math.sqrt(d); }
        softmax(a);
        for (let j = 0; j < n; j++) for (let c = c0; c < c0 + d; c++) y[i * D + c] += a[j] * v[j * D + c];
      }
      add(x, mul(y, w["o" + l], D, D));
      // then each word is worked over on its own
      h = mul(norm(x, w["nb" + l], w["mb" + l], D), w["f" + l], D, F, w["fb" + l]);
      for (let i = 0; i < h.length; i++) if (h[i] < 0) h[i] = 0;
      add(x, mul(h, w["g" + l], F, D, w["gb" + l]));
    }
    x = norm(x, w.nz, w.mz, D);
    // each kind of clause picks the words it cares about, and judges the sentence by those
    const look = mul(x, w.look, D, K), odds = new Float32Array(K), seen = [];
    for (let c = 0; c < K; c++) {
      const a = new Float32Array(n); for (let i = 0; i < n; i++) a[i] = look[i * K + c];
      softmax(a); seen.push(a);
      let s = w.bias[c];
      for (let i = 0; i < n; i++) if (a[i] > 1e-6) { let t = 0; for (let k = 0; k < D; k++) t += x[i * D + k] * w.out[c * D + k]; s += a[i] * t; }
      odds[c] = s;
    }
    this.recall(ids, odds);
    return { odds, seen };
  }

  /** A second opinion from plain memory: every word, pair and "word _ word" has scores of its own. */
  recall(ids, odds) {
    const { B } = this, K = odds.length, wide = this.w.wide, by = 1 / Math.sqrt(ids.length);
    const take = slot => { for (let c = 0; c < K; c++) odds[c] += wide[slot * K + c] * by; };
    ids.forEach((id, i) => {
      take((id * 7919) % B);
      if (i + 1 < ids.length) take((id * 31337 + ids[i + 1] * 101 + 17) % B);
      if (i + 2 < ids.length) take((id * 15485863 + ids[i + 2] * 211 + 5) % B);
    });
  }

  /** The chance that this sentence holds each kind of clause. */
  read(text) { return Float32Array.from(this.run(words(text).map(w => this.ids.get(w) ?? 1)).odds, v => 1 / (1 + Math.exp(-v))); }

  /** What some words are about: their vectors added up, rare words counting more. */
  gist(list) {
    const { E } = this, g = new Float32Array(E); let any = 0;
    for (const w of list) { const i = this.ids.get(w); if (i > 1) { const r = Math.log(1 + i / 60); any++; for (let e = 0; e < E; e++) g[e] += this.w.emb[i * E + e] * r; } }
    const len = Math.hypot(...g) || 1; for (let e = 0; e < E; e++) g[e] /= len;
    return any ? g : null;
  }
}

function mul(x, m, a, b, bias) {
  const n = x.length / a, y = new Float32Array(n * b);
  for (let i = 0; i < n; i++) {
    const row = i * b;
    for (let k = 0; k < a; k++) { const v = x[i * a + k], at = k * b; if (v) for (let j = 0; j < b; j++) y[row + j] += v * m[at + j]; }
    if (bias) for (let j = 0; j < b; j++) y[row + j] += bias[j];
  }
  return y;
}
function norm(x, scale, shift, D) {
  const y = new Float32Array(x.length);
  for (let i = 0; i < x.length; i += D) {
    let mean = 0, v = 0;
    for (let k = 0; k < D; k++) mean += x[i + k];
    mean /= D;
    for (let k = 0; k < D; k++) v += (x[i + k] - mean) ** 2;
    const s = 1 / Math.sqrt(v / D + 1e-5);
    for (let k = 0; k < D; k++) y[i + k] = (x[i + k] - mean) * s * scale[k] + shift[k];
  }
  return y;
}
function add(x, y) { for (let i = 0; i < x.length; i++) x[i] += y[i]; }
function softmax(a) {
  let m = -Infinity, s = 0;
  for (const v of a) if (v > m) m = v;
  for (let i = 0; i < a.length; i++) s += a[i] = Math.exp(a[i] - m);
  for (let i = 0; i < a.length; i++) a[i] /= s;
}
