// The wall: sets a whole contract on one sheet, and draws it, the camera and the magnifying glass on the graphics card.

const SERIF = "Fine", BIG = "Archivo";
const LH = 1.24, COL = 19, GAP = 1.8; // line height, column width and gutter, all in ems

/* ------------------------------------------------------------ setting the type */
const pen = document.createElement("canvas").getContext("2d");
const widths = new Map();
function wide(word, bold) {
  const key = (bold ? "b" : "r") + word;
  let w = widths.get(key);
  if (w === undefined) { pen.font = `${bold ? 800 : 500} 100px ${SERIF}`; w = pen.measureText(word).width / 100; widths.set(key, w); }
  return w;
}
const SPACE = () => wide(" ", false) * 1.1;

// paragraphs: [{ kind: "title" | "head" | "text", words: [{ t, s }] }] where s is the sentence a word belongs to
function flow(paragraphs, em) { // break into lines, everything in ems
  const lines = [], space = SPACE();
  for (const p of paragraphs) {
    const bold = p.kind !== "text", full = [];
    if (lines.length && p.kind !== "text") lines.push({ gap: p.kind === "head" ? 0.9 : 1.2 });
    let row = [], x = 0;
    const push = last => {
      if (!row.length) return;
      const free = em - (x - space), stretch = !last && !bold && free < em * 0.34 && row.length > 1 && free / (row.length - 1) < space * 2 ? free / (row.length - 1) : 0;
      const shift = p.kind === "title" ? free / 2 : 0;
      row.forEach((w, i) => { w.x += i * stretch + shift; });
      lines.push({ words: row, bold }); row = []; x = 0;
    };
    for (const w of p.words) {
      const n = wide(w.t, bold);
      if (x && x + n > em + 0.01) push(false);
      row.push({ t: w.t, s: w.s, x, w: n }); x += n + space;
    }
    push(true);
    if (p.kind === "text") lines.push({ gap: 0.22 });
  }
  return lines;
}
function fill(lines, room) { // pour the lines into columns, and say how many it took
  let c = 0, y = 0;
  for (const l of lines) {
    const h = l.words ? LH : l.gap;
    if (y + h > room) { c++; y = 0; if (!l.words) continue; }
    if (!l.words && y === 0) continue;
    l.c = c; l.y = y; y += h;
  }
  return c + 1;
}
export function setSheet(paragraphs, W, H, cap = 15) { // the largest type that gets the whole contract on the sheet
  let lo = 1.2, hi = 15, best = null;
  for (let i = 0; i < 13; i++) {
    const f = (lo + hi) / 2, cols = Math.max(1, Math.round((W / f + GAP) / (COL + GAP))), em = (W / f - GAP * (cols - 1)) / cols;
    const lines = flow(paragraphs, em);
    if (fill(lines, H / f) <= cols) { best = { f, cols, em, lines }; lo = f; } else hi = f;
  }
  if (best.f > cap) { // a short contract stays in small print, on a smaller sheet
    const f = cap, most = Math.max(1, Math.floor((W / f + GAP) / (COL + GAP))), em = Math.min(COL, W / f), lines = flow(paragraphs, em);
    let cols = Math.min(2, most); while (cols < most && fill(lines, H / f) > cols) cols++;
    let a = 4, b = H / f; for (let i = 0; i < 14; i++) { const m = (a + b) / 2; if (fill(lines, m) <= cols) b = m; else a = m; }
    if (fill(lines, b) <= cols) { best = { f, cols, em, lines }; W = (cols * (em + GAP) - GAP) * f; H = b * f; }
    else fill(best.lines, H / best.f);
  }
  const { f, em } = best, out = [];
  for (const l of best.lines) if (l.words) out.push({ x: l.c * (em + GAP) * f, y: l.y * f, c: l.c, bold: l.bold, words: l.words });
  const spans = []; // for each sentence, the strips it covers
  for (const l of out) for (const w of l.words) {
    if (w.s < 0) continue;
    const list = (spans[w.s] ||= []), last = list.at(-1), a = l.x + w.x * f, b = a + w.w * f;
    if (last && last.line === l) last.b = b; else list.push({ line: l, c: l.c, a, b, y: l.y });
  }
  return { f, W, H, cols: best.cols, colW: em * f, lh: LH * f, lines: out, spans };
}

/* ------------------------------------------------------------ the picture */
const VERT = `#version 300 es
in vec2 a; void main() { gl_Position = vec4(a, 0., 1.); }`;
const FRAG = `#version 300 es
precision highp float;
uniform vec2 view, sheet; uniform float dpr;
uniform vec3 cam;            // centre on the sheet, zoom
uniform vec2 blur;           // how far the sheet moved this frame
uniform vec4 glass;          // centre on screen, radius, turn
uniform float lift, open_, sweep, head, dim;
uniform vec2 lensAt; uniform float lensZoom, lensSpan;
uniform sampler2D print, marks, lens, loupe, shadow, grain;
uniform vec3 paper, ink, pink, desk;
uniform float panels;
out vec4 o;

// The sheet starts folded like a leaflet and opens out. Finds the point of the sheet under a pixel.
vec4 unfold(vec2 q) { // -> sheet x, sheet y, light, inside
  float w = sheet.x / panels, side = sheet.x * .5;
  if (open_ > .999) {
    float k = floor(q.x / w), even = mod(k, 2.);
    float t = fract(q.x / w), l = even < .5 ? mix(1.012, .985, t) : mix(1.0, 1.02, t);
    return vec4(q, l, step(0., q.x) * step(0., q.y) * step(q.x, sheet.x) * step(q.y, sheet.y));
  }
  float th = (1. - open_) * 1.46, dx = w * cos(th), h = w * sin(th), F = 2100.;
  float X = q.x - side, Y = q.y - sheet.y * .5, best = 1e9; vec4 r = vec4(0.);
  for (int i = 0; i < 12; i++) {
    float k = float(i); if (k >= panels) break;
    float x0 = (k - panels * .5) * dx, z0 = mod(k, 2.) < .5 ? h : 0., dz = mod(k, 2.) < .5 ? -h : h;
    float t = (F * x0 - X * (F + z0)) / (X * dz - F * dx);
    if (t < 0. || t > 1.) continue;
    float z = z0 + t * dz; if (z > best) continue;
    float y = Y * (F + z) / F + sheet.y * .5;
    if (y < 0. || y > sheet.y) continue;
    best = z;
    float n = mod(k, 2.) < .5 ? 1. : -1.;
    float l = 1. + n * sin(th) * .30 - z / (h + 1.) * .22 * smoothstep(.0, .5, th);
    r = vec4((k + t) * w, y, l, 1.);
  }
  return r;
}
vec3 printAt(vec2 q) { return texture(print, q / sheet).rgb; }

void main() {
  vec2 p = vec2(gl_FragCoord.x, view.y * dpr - gl_FragCoord.y) / dpr;
  vec2 q = (p - view * .5) / cam.z + cam.xy;
  vec4 s = unfold(q);
  vec2 g = p - glass.xy; float R = glass.z, d = length(g) / R;
  float fibre = texture(grain, q / 230.).r - .5, tooth = texture(grain, p / 97.).r - .5;
  // the desk, and the soft shadow the sheet throws on it
  vec3 c = desk * (1. + tooth * .10) * (1.08 - .35 * length((p - view * vec2(.3, .2)) / view));
  vec2 away = max(max(-q, q - sheet), 0.);
  c *= 1. - .62 * exp(-length(away - vec2(-6., 10.)) / 30.) * step(.999, open_);
  if (s.w > .5) {
    vec3 sheetC = paper * s.z * (1. + fibre * .055 + tooth * .035);
    sheetC *= 1. - .07 * smoothstep(.45, 1.1, length((p - view * vec2(.42, .4)) / view));
    vec3 t = vec3(0.);
    for (int i = 0; i < 6; i++) t += printAt(s.xy + blur * (float(i) / 5. - .5));
    t /= 6.;
    float seen = smoothstep(sweep + 3., sweep - 3., s.x);
    float m = texture(marks, s.xy / sheet).r * seen, near = exp(-abs(s.x - sweep) / 34.) * step(.5, sweep) * step(sweep, sheet.x);
    sheetC = mix(sheetC, sheetC * .35 + pink * .72, m);
    float tone = mix(mix(mix(.62, .44, head), .92, seen), .92, m) * (1. - dim * .35);
    sheetC = mix(sheetC, ink, t.r * tone);
    sheetC = mix(sheetC, ink * (1. + tooth * .16), t.g * head);
    sheetC += near * vec3(.10, .09, .16);
    c = sheetC;
  }
  // the shadow of the glass
  float cs = cos(glass.w), sn = sin(glass.w); mat2 turn = mat2(cs, -sn, sn, cs);
  vec2 su = (turn * (g - lift * R * vec2(.16, .22)) / R + 1.45) / 4.8;
  float sh = 0.;
  if (all(greaterThan(su, vec2(0.))) && all(lessThan(su, vec2(1.)))) sh = texture(shadow, su).a;
  c *= mix(vec3(1.), vec3(.60, .47, .52), sh * (.86 - lift * .3));
  // light gathered by the lens falls in a bright patch inside the shadow
  vec2 hot = g / R - vec2(.36, .44) - lift * vec2(.16, .22);
  c += vec3(.20, .16, .10) * exp(-dot(hot, hot) * 7.) * step(1.0, d) * s.w;
  if (d < 1.01) { // through the glass
    float e = 1. + .10 * d * d + .30 * pow(d, 6.);
    vec3 cov; vec2 hl; float gH = 0.;
    for (int i = 0; i < 3; i++) {
      vec2 u = g * e * (1. + (float(i) - 1.) * .011 * d * d) / lensSpan + .5;
      vec4 a = texture(lens, u); cov[i] = a.r; if (i == 1) { hl = a.gb; gH = a.b; }
    }
    vec3 under = paper * (1.05 + fibre * .02);
    vec2 lq = lensAt + g * e / lensZoom; // where on the sheet
    vec2 off = max(max(-lq, lq - sheet), 0.) * lensZoom;
    under = mix(under, under * .16 + pink * .92, hl.x);
    under = mix(under, ink, max(cov, vec3(gH * head)));
    under = mix(under, desk * .9, smoothstep(0., 2., max(off.x, off.y)));
    under *= 1. - .34 * smoothstep(.72, 1.0, d) * (0.7 + .3 * dot(normalize(g + .001), vec2(-.6, -.8)));
    under += vec3(.10) * smoothstep(.9, .2, length(g / R - vec2(.18, .30)));
    // two window reflections that slide as the glass moves
    vec2 v = g / R + vec2(.03, .02) * sin(glass.xy / 90.); float a = atan(v.y, v.x), r = length(v);
    float win = smoothstep(.62, .66, r) * smoothstep(.86, .82, r) * smoothstep(-2.95, -2.88, a) * smoothstep(-1.86, -1.93, a);
    float low = smoothstep(.80, .83, r) * smoothstep(.91, .88, r) * smoothstep(.42, .50, a) * smoothstep(1.02, .94, a);
    under = mix(under, vec3(1.), win * (.34 + .16 * v.x) + low * .22);
    c = mix(under, c, smoothstep(1.0, 1.01, d));
  }
  vec2 bu = (turn * g / R + 1.45) / 4.8;
  if (all(greaterThan(bu, vec2(0.))) && all(lessThan(bu, vec2(1.)))) { vec4 b = texture(loupe, bu);
    // the metal was photographed over yellow paper; where it hangs over the desk it has to reflect the desk instead
    float offSheet = smoothstep(0., 46., length(max(max(-q, q - sheet), 0.)) * cam.z), yellow = clamp((b.r - b.b + .12 * b.a) * 2.6 / max(b.a, .02), 0., 1.) * step(b.b, b.r + .16 * b.a);
    b.rgb = mix(b.rgb, desk * 1.35 * b.a + b.rgb * .10, yellow * offSheet);
    c = b.rgb + c * (1. - b.a); }
  o = vec4(c, 1.);
}`;

const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);

export class Wall {
  constructor(canvas, colours) {
    this.canvas = canvas;
    const gl = this.gl = canvas.getContext("webgl2", { alpha: false, antialias: false, powerPreference: "high-performance" });
    if (!gl) throw new Error("no webgl");
    const make = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
    const pr = this.pr = gl.createProgram();
    gl.attachShader(pr, make(gl.VERTEX_SHADER, VERT)); gl.attachShader(pr, make(gl.FRAGMENT_SHADER, FRAG)); gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(pr));
    gl.useProgram(pr);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.bindAttribLocation(pr, 0, "a"); gl.vertexAttribPointer(gl.getAttribLocation(pr, "a"), 2, gl.FLOAT, false, 0, 0);
    this.at = new Proxy({}, { get: (t, k) => (t[k] !== undefined ? t[k] : (t[k] = gl.getUniformLocation(pr, k))) });
    this.tex = {};
    ["print", "marks", "lens", "loupe", "shadow", "grain"].forEach((n, i) => { this.tex[n] = { unit: i, id: gl.createTexture() }; gl.uniform1i(this.at[n], i); this.fill(n, new Uint8Array(4)); });
    for (const [k, v] of Object.entries(colours)) gl.uniform3fv(this.at[k], hex(v));
    this.printed = document.createElement("canvas"); this.marked = document.createElement("canvas"); this.lensed = document.createElement("canvas");
    this.lost = false;
  }
  fill(name, src, repeat = false, mips = false) {
    const gl = this.gl, t = this.tex[name];
    gl.activeTexture(gl.TEXTURE0 + t.unit); gl.bindTexture(gl.TEXTURE_2D, t.id);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, name === "loupe" || name === "shadow");
    if (src instanceof Uint8Array) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, src);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
    const wrap = repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    if (mips) gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  }
  size(w, h, dpr) {
    this.w = w; this.h = h; this.dpr = dpr;
    this.canvas.width = Math.round(w * dpr); this.canvas.height = Math.round(h * dpr);
    this.gl.viewport(0, 0, this.canvas.width, this.canvas.height);
  }
  print(sheet, headline) { // sheet: from setSheet; pad: its margins. headline: big words painted over the print
    this.sheet = sheet;
    const { pad } = sheet, W = sheet.W + pad * 2, H = sheet.H + pad * 2, k = this.k = Math.min(this.dpr * 1.4, 4096 / W, 4096 / H), c = this.printed, x = c.getContext("2d");
    this.full = [W, H]; c.width = Math.round(W * k); c.height = Math.round(H * k);
    x.fillStyle = "#000"; x.fillRect(0, 0, c.width, c.height); x.globalCompositeOperation = "lighter";
    x.setTransform(k, 0, 0, k, pad * k, pad * k); x.textBaseline = "alphabetic";
    this.words(x, sheet, "rgb(255,0,0)", k, pad * k, pad * k);
    this.headline = headline;
    if (headline) this.big(x, "rgb(0,255,0)");
    this.fill("print", c, false, true);
    this.marked.width = Math.round(W * Math.min(k, 1.5)); this.marked.height = Math.round(H * Math.min(k, 1.5));
    this.mark([]);
  }
  words(x, sheet, colour, k, px, py) { // type is set at its final size in pixels: tiny type scaled up would lose its spacing
    const f = sheet.f; let bold = null; x.save(); x.setTransform(1, 0, 0, 1, 0, 0); x.fillStyle = colour;
    for (const l of sheet.lines) {
      if (bold !== l.bold) { bold = l.bold; x.font = `${bold ? 800 : 500} ${f * k}px ${SERIF}`; }
      for (const w of l.words) x.fillText(w.t, px + (l.x + w.x * f) * k, py + (l.y + f * 0.95) * k);
    }
    x.restore();
  }
  big(x, colour) {
    const h = this.headline;
    x.fillStyle = colour; x.font = `900 ${h.stretch || ""} ${h.size}px ${BIG}`;
    // spacing is set letter by letter, because not every browser can do it on a canvas
    const kern = (a, b) => x.measureText(a + b).width - x.measureText(a).width - x.measureText(b).width;
    h.lines.forEach((t, i) => {
      let at = h.x;
      [...t].forEach((c, k) => { x.fillText(c, at, h.y + i * h.size * h.lead); at += x.measureText(c).width + (t[k + 1] ? kern(c, t[k + 1]) : 0) + h.track * h.size * (c === " " || t[k + 1] === " " ? 0 : 1); });
    });
  }
  mark(sentences) {
    const { sheet, marked: c } = this, x = c.getContext("2d"), k = c.width / this.full[0];
    x.setTransform(1, 0, 0, 1, 0, 0); x.fillStyle = "#000"; x.fillRect(0, 0, c.width, c.height);
    x.setTransform(k, 0, 0, k, sheet.pad * k, sheet.pad * k); x.fillStyle = "#f00";
    this.found = new Set(sentences);
    for (const s of sentences) this.strips(x, s);
    this.fill("marks", c);
  }
  strips(x, s) {
    const { spans, lh, f } = this.sheet;
    for (const r of spans[s] || []) x.fillRect(r.a - f * 0.3, r.y - f * 0.04, r.b - r.a + f * 0.6, lh * 0.94);
  }
  middle(s) { // where the glass should stand to read a sentence: the middle of its tallest part
    const { spans, lh, pad } = this.sheet, list = spans[s]; if (!list) return null;
    const by = {}; for (const r of list) (by[r.c] ||= []).push(r);
    const part = Object.values(by).sort((a, b) => b.length - a.length)[0];
    const a = Math.min(...part.map(r => r.a)), b = Math.max(...part.map(r => r.b));
    return [pad + (a + b) / 2, pad + (part[0].y + part.at(-1).y + lh) / 2, part.length];
  }
  look(at, R, zoom, focus, head = 0) { // draw what's under the glass, large and sharp
    const { sheet, dpr } = this, c = this.lensed, span = R * 2.86, px = Math.round(span * dpr), x = c.getContext("2d");
    if (c.width !== px) c.width = c.height = px;
    const k = zoom * dpr;
    x.setTransform(1, 0, 0, 1, 0, 0); x.globalCompositeOperation = "source-over"; x.fillStyle = "#000"; x.fillRect(0, 0, px, px); x.globalCompositeOperation = "lighter";
    x.setTransform(k, 0, 0, k, px / 2 - (at[0] - sheet.pad) * k, px / 2 - (at[1] - sheet.pad) * k);
    const half = span / 2 / zoom, cx = at[0] - sheet.pad, cy = at[1] - sheet.pad, f = sheet.f;
    x.fillStyle = "rgb(0,255,0)"; if (focus >= 0) this.strips(x, focus);
    let bold = null; x.textBaseline = "alphabetic"; x.setTransform(1, 0, 0, 1, 0, 0);
    const ox = px / 2 - cx * k, oy = px / 2 - cy * k;
    for (const l of sheet.lines) {
      if (l.y > cy + half || l.y + sheet.lh < cy - half || l.x > cx + half || l.x + sheet.colW < cx - half) continue;
      if (bold !== l.bold) { bold = l.bold; x.font = `${bold ? 800 : 500} ${f * k}px ${SERIF}`; }
      for (const w of l.words) {
        const X = l.x + w.x * f; if (X > cx + half || X + w.w * f < cx - half) continue;
        x.fillStyle = focus < 0 || w.s === focus ? "rgb(255,0,0)" : "rgb(150,0,0)";
        x.fillText(w.t, ox + X * k, oy + (l.y + f * 0.95) * k);
      }
    }
    x.setTransform(k, 0, 0, k, ox, oy);
    if (head > 0 && this.headline) { this.big(x, "rgb(0,0,255)"); }
    this.fill("lens", c);
    this.lensInfo = [at, zoom, span];
  }
  draw(s) {
    const gl = this.gl, u = this.at, [at, zoom, span] = this.lensInfo;
    gl.uniform2f(u.view, this.w, this.h); gl.uniform2f(u.sheet, ...this.full); gl.uniform1f(u.dpr, this.canvas.width / this.w);
    gl.uniform3f(u.cam, s.x, s.y, s.z); gl.uniform2f(u.blur, s.bx, s.by); gl.uniform4f(u.glass, s.gx, s.gy, s.r, s.turn);
    gl.uniform1f(u.lift, s.lift); gl.uniform1f(u.open_, s.open); gl.uniform1f(u.sweep, s.sweep); gl.uniform1f(u.head, s.head); gl.uniform1f(u.dim, s.dim);
    gl.uniform2f(u.lensAt, ...at); gl.uniform1f(u.lensZoom, zoom); gl.uniform1f(u.lensSpan, span); gl.uniform1f(u.panels, s.panels);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
