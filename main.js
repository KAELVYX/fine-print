// The show: unfolds the contract, moves the camera and the glass, and puts what the model finds in front of you.
import { Wall, setSheet } from "./wall.js";
import { parse } from "./doc.js";
import { Reader } from "./reader.js";
import { CLAUSES, figure } from "./clauses.js";
import { Finder } from "./ask.js";

const $ = id => document.getElementById(id), body = document.body, stage = $("stage"), canvas = $("wall");
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
const picture = src => new Promise((yes, no) => { const i = new Image(); i.onload = () => yes(i); i.onerror = no; i.src = src; });
const ease = t => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2), out = t => 1 - (1 - t) ** 4, mix = (a, b, t) => a + (b - a) * t, clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/* ------------------------------------------------------------ what's on the wall */
let wall, reader, facts, contract, finds = [], place = -1, answer = null, finder, own = false;
let w = 0, h = 0, small = false, pad = 26, lensZoom = 3;
const s = { x: 0, y: 0, z: 1, bx: 0, by: 0, gx: 0, gy: 0, r: 200, turn: 0, lift: 0, open: calm ? 1 : 0, sweep: 0, head: 1, dim: 0, panels: 8 }; // everything the picture needs
const glass = { x: 0, y: 0, vx: 0, vy: 0, tx: 0, ty: 0, follow: false }; // where the glass is on screen, and where it's heading
let quality = 1, slow = 0; // a weak graphics card behind a very sharp screen gets fewer pixels, so the motion stays smooth
let focus = -1, fly = null, sweeping = null, opening = null, dirty = true, last = 0, lensKey = "";

function headline() {
  const size = small ? Math.min(w * 0.158, h * 0.105) : Math.min(w * 0.098, h * 0.168);
  return { lines: ["What did", "you just", "sign?"], size, lead: 0.9, track: -0.045, x: -size * 0.05, y: (small ? 74 : h * 0.125) - pad + size * 0.72, stretch: "expanded" };
}
function resize(force) {
  const nw = stage.clientWidth, nh = stage.clientHeight; if (nw === w && nh === h && force !== true) return;
  w = nw; h = nh; small = matchMedia("(max-width: 760px), (max-aspect-ratio: 19/20)").matches;
  pad = small ? 16 : Math.max(26, w * 0.022);
  const sharp = Math.min(devicePixelRatio || 1, 2, Math.sqrt(3.4e6 / (w * h))); wall.size(w, h, Math.max(Math.min(1, sharp), sharp * quality)); // sharp, but never more pixels than a laptop can push
  s.panels = small ? 4 : 8; s.r = small ? Math.min(w * 0.38, h * 0.2) : Math.min(h * 0.325, w * 0.19);
  layOut();
  const [x, y] = perch(); Object.assign(glass, { x, y, tx: x, ty: y, vx: 0, vy: 0 });
  if (body.dataset.mode === "tour" && place >= 0) aim(current(), true); else home();
}
function layOut() {
  const sheet = setSheet(contract.paragraphs, w - pad * 2, h - pad * 2, own ? (small ? 7.6 : 11) : 15); sheet.pad = pad;
  wall.print(sheet, headline()); wall.mark(finds.map(f => f.s));
  lensZoom = Math.min((small ? 17 : 27) / sheet.f, (1.76 * s.r) / sheet.colW); lensKey = ""; dirty = true;
}
const home = () => { [s.x, s.y] = wall.full.map(v => v / 2); s.z = 1; }; // the whole sheet, in the middle of the screen
const perch = () => (body.dataset.mode === "tour" ? (small ? [w * 0.5, h * 0.3] : [w * 0.335, h * 0.485]) : small ? [w * 0.56, h * 0.56] : [w * 0.735, h * 0.46]);

/* ------------------------------------------------------------ every frame */
function frame(now) {
  const gap = now - last, dt = Math.min(0.033, gap / 1000 || 0.016); last = now;
  requestAnimationFrame(frame);
  if (away) return;
  if (body.dataset.mode === "hero" && !opening && !calm && quality > 0.6 && wall.dpr > 1) {
    slow = gap > 42 && gap < 400 ? slow + 1 : Math.max(0, slow - 0.5);
    if (slow > 10) { slow = 0; quality *= 0.8; const { x, y, vx, vy } = glass; resize(true); Object.assign(glass, { x, y, vx, vy }); }
  }
  const wx = s.x, wy = s.y;
  if (opening) { const t = clamp((now - opening.t) / 1700, 0, 1); s.open = out(t); dirty = true; if (t > 0.5) body.classList.add("in"); if (t === 1) opening = null; }
  if (fly) {
    const t = clamp((now - fly.t) / fly.d, 0, 1), k = ease(t);
    s.x = mix(fly.from[0], fly.to[0], k); s.y = mix(fly.from[1], fly.to[1], k);
    s.z = mix(fly.from[2], fly.to[2], k) - fly.dip * Math.sin(Math.PI * k); s.lift = Math.sin(Math.PI * k) * fly.high;
    if (t === 1) fly = null; dirty = true;
  }
  if (sweeping) {
    const t = clamp((now - sweeping.t) / sweeping.d, 0, 1); s.sweep = mix(-20, wall.full[0] + 60, t * t * (3 - 2 * t));
    glass.tx = clamp(s.sweep + (w - wall.full[0]) / 2, s.r * 0.4, w - s.r * 0.5); glass.ty = h * (small ? 0.42 : 0.47) + Math.sin(t * 9) * h * 0.17;
    const n = sweeping.at.filter(x => x <= s.sweep).length; if (n !== sweeping.n) { sweeping.n = n; tally(n); }
    if (t === 1) { const go = sweeping.done; sweeping = null; go(); } dirty = true;
  }
  if (s.head > 0 && (sweeping || body.dataset.mode === "tour")) { s.head = Math.max(0, s.head - dt * 4); dirty = true; }
  // the glass is on a spring, and trails the sheet when the camera flies
  const drift = body.dataset.mode === "hero" && !glass.follow && !calm && !opening ? [Math.sin(now / 1900) * 9, Math.cos(now / 2500) * 7] : [0, 0];
  const pullX = clamp((s.x - wx) / dt * 0.032, -60, 60), pullY = clamp((s.y - wy) / dt * 0.032, -60, 60);
  const stiff = glass.held ? 420 : sweeping ? 60 : 110, damp = glass.held ? 40 : sweeping ? 13 : 17;
  glass.vx += ((glass.tx + drift[0] - pullX - glass.x) * stiff - glass.vx * damp) * dt; glass.vy += ((glass.ty + drift[1] - pullY - glass.y) * stiff - glass.vy * damp) * dt;
  if (calm) { glass.x = glass.tx; glass.y = glass.ty; glass.vx = glass.vy = 0; } else { glass.x += glass.vx * dt; glass.y += glass.vy * dt; }
  if (Math.abs(glass.vx) + Math.abs(glass.vy) > 1.5) dirty = true;
  if (dirty) {
    dirty = false;
    s.turn += (clamp(glass.vx * 0.00016 + (s.x - wx) / dt * 0.00005, -0.16, 0.16) - s.turn) * Math.min(1, dt * 9);
    if (Math.abs(s.turn) > 0.0006) dirty = true;
    s.bx = clamp((s.x - wx) * 0.9, -40, 40); s.by = clamp((s.y - wy) * 0.9, -40, 40);
    s.gx = glass.x; s.gy = glass.y;
    const at = [(s.gx - w / 2) / s.z + s.x, (s.gy - h / 2) / s.z + s.y], key = at.map(v => v.toFixed(2)).join() + focus + s.r + (s.head > 0);
    if (key !== lensKey) { wall.look(at, s.r, lensZoom, focus, s.head); lensKey = key; }
    wall.draw(s);
  }
}
let away = false; // nothing is drawn while the wall is scrolled out of sight
new IntersectionObserver(([e]) => { away = !e.isIntersecting; dirty = true; }).observe(stage);

/* ------------------------------------------------------------ flying to a line */
const current = () => answer || finds[place];
function aim(find, now = false) {
  const spot = wall.middle(find.s); if (!spot) return;
  const [tx, ty] = perch(), z = small ? 1.5 : 1.24, to = [spot[0] - (tx - w / 2) / z, spot[1] - (ty - h / 2) / z, z];
  Object.assign(glass, { tx, ty }); focus = find.s; lensKey = ""; dirty = true;
  if (now || calm) { fly = null; [s.x, s.y, s.z] = to; s.lift = 0; return; }
  const far = Math.hypot(to[0] - s.x, to[1] - s.y);
  fly = { from: [s.x, s.y, s.z], to, t: performance.now(), d: clamp(520 + far * 0.75, 620, 1350), dip: clamp(far / 2600, 0, 0.2), high: clamp(far / 500, 0.15, 1) };
}
function tally(n) { $("count").textContent = n; $("tally").classList.toggle("long", n > 99); }
function mode(m) { body.dataset.mode = m; }
function slip(find) {
  const el = $("slip"), had = el.classList.contains("show");
  el.classList.remove("show");
  setTimeout(() => {
    const c = CLAUSES[find.kind], where = (contract.sentences[find.s].text.match(/^(\d+(?:\.\d+)+|\d+\.)/) || [""])[0].replace(/\.$/, "");
    $("slipWhere").textContent = find.asked ? (where ? `Section ${where} answers this` : "This line answers it") : where ? `Section ${where}` : "In the contract";
    $("slipNo").textContent = find.asked && !finds.some(f => f.s === find.s) ? `${finds.length} marked` : `${place + 1} of ${finds.length}`; el.classList.toggle("asked", !!find.asked);
    $("slipName").textContent = find.nothing ? "Nothing in here answers that" : c ? c.name : "Here's the line";
    $("slipMeans").textContent = find.nothing ? "Try other words, or ask about one thing at a time." : c ? c.means : "The closest line to your question is under the glass.";
    if (find.nothing) $("slipWhere").textContent = "Searched every line";
    $("slipFigure").textContent = c && !find.nothing ? figure(find.kind, contract.sentences[find.s].text) : "";
    $("slipQuote").textContent = find.nothing ? "" : contract.sentences[find.s].text;
    el.classList.add("show");
  }, calm ? 0 : had ? 260 : fly ? fly.d * 0.55 : 120);
}
function show(i) { if (!finds.length) return; place = (i + finds.length) % finds.length; answer = null; mode("tour"); aim(finds[place]); slip(finds[place]); }

/* ------------------------------------------------------------ reading */
const ORDER = Object.keys(CLAUSES);
let helper = null;
try { helper = new Worker(new URL("./worker.js", import.meta.url), { type: "module" }); helper.onerror = () => { helper = null; }; } catch { /* read on this thread instead */ }
function chancesFor(lines, step) { // every sentence through the model
  const here = async () => {
    const out = []; let ms = 0;
    while (out.length < lines.length) { const a = performance.now(); while (out.length < lines.length && performance.now() - a < 9) out.push(reader.read(lines[out.length])); ms += performance.now() - a; step(out.length); await new Promise(r => setTimeout(r, 0)); }
    return { chances: out, ms };
  };
  if (!helper) return here();
  return new Promise(yes => {
    helper.onmessage = ({ data }) => (data.chances ? yes(data) : step(data.done));
    helper.onerror = () => { helper = null; yes(here()); };
    helper.postMessage(lines);
  });
}
async function read() {
  const list = contract.sentences;
  $("countWord").textContent = "lines read";
  const { chances, ms } = await chancesFor(list.map(l => l.text), n => {
    tally(n); if (calm) return;
    glass.tx = w * 0.16; glass.ty = h * (0.46 + 0.16 * Math.sin((n / list.length) * 9)); dirty = true;
  });
  const picked = [];
  chances.forEach((p, i) => {
    let best = -1; p.forEach((v, k) => { if (v >= reader.bars[k] && (best < 0 || v - reader.bars[k] > p[best] - reader.bars[best])) best = k; });
    if (best >= 0) picked.push({ s: i, kind: reader.labels[best], p: p[best] });
  });
  picked.sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || b.p - a.p || a.s - b.s);
  finds = picked; finder = new Finder(reader, list.map(l => l.text), chances);
  return ms / 1000;
}
async function start() {
  if (!reader || sweeping) return;
  mode("read"); $("slip").classList.remove("show"); tally("0"); focus = -1; answer = null; place = -1; s.sweep = 0.6; glass.follow = false;
  const [fw, fh] = wall.full; if (s.z !== 1 || s.x !== fw / 2) fly = { from: [s.x, s.y, s.z], to: [fw / 2, fh / 2, 1], t: performance.now(), d: 600, dip: 0, high: 0.3 };
  const seconds = await read();
  wall.mark(finds.map(f => f.s)); lensKey = ""; tally("0");
  $("countWord").textContent = finds.length === 1 ? "line to look at" : "lines to look at";
  $("score").textContent = finds.length ? `${finds.length} of ${contract.sentences.length} lines marked, read in ${seconds < 0.1 ? "under 0.1" : seconds.toFixed(1)} s` : `${contract.sentences.length} lines read`;
  list();
  const at = finds.map(f => wall.middle(f.s)[0]);
  const done = () => { s.sweep = 1e5; tally(finds.length); setTimeout(() => (finds.length ? show(0) : nothing()), calm ? 0 : 750); };
  if (calm) { s.head = 0; s.sweep = 1e5; done(); return; }
  sweeping = { t: performance.now(), d: small ? 2300 : 2700, at, n: 0, done };
}
function nothing() { mode("tour"); const [tx, ty] = perch(); Object.assign(glass, { tx, ty }); $("slip").classList.add("show"); $("slipWhere").textContent = "Read every line"; $("slipNo").textContent = ""; $("slipName").textContent = "No traps found"; $("slipMeans").textContent = "None of the 24 kinds of clause it knows turned up. It only knows business contracts in English, so read it yourself too."; $("slipFigure").textContent = ""; }
function load(text) { contract = parse(text); finds = []; place = -1; }

function list() { // everything it found, below the stage
  $("foundTitle").textContent = finds.length === 1 ? "The line it marked" : finds.length ? `All ${finds.length} lines it marked` : "Nothing marked in this one";
  $("foundList").replaceChildren(...finds.map((f, i) => {
    const li = document.createElement("li"), b = document.createElement("button"), t = document.createElement("b"), n = document.createElement("span"), k = document.createElement("i"), q = document.createElement("q");
    n.textContent = CLAUSES[f.kind].name; k.textContent = figure(f.kind, contract.sentences[f.s].text); q.textContent = contract.sentences[f.s].text;
    t.append(n, k); b.append(t, q); li.append(b); b.onclick = () => { scrollTo({ top: 0, behavior: calm ? "auto" : "smooth" }); show(i); };
    return li;
  }));
}

/* ------------------------------------------------------------ hands on the glass */
let grab = null;
const onGlass = (x, y) => Math.hypot(x - glass.x, y - glass.y) < s.r * 1.12;
// on a touch screen a finger on the glass moves it, and a finger anywhere else scrolls the page
canvas.addEventListener("touchstart", e => { if (onGlass(e.touches[0].clientX, e.touches[0].clientY)) e.preventDefault(); }, { passive: false });
canvas.addEventListener("pointerdown", e => { grab = { x: e.clientX, y: e.clientY, gx: glass.x, gy: glass.y, moved: false }; });
addEventListener("pointermove", e => {
  if (grab) {
    const dx = e.clientX - grab.x, dy = e.clientY - grab.y;
    if (!grab.moved && (Math.hypot(dx, dy) < 6 || (e.pointerType === "touch" && !onGlass(grab.x, grab.y)))) return;
    if (!grab.moved) { grab.moved = true; glass.held = true; focus = -1; lensKey = ""; canvas.classList.add("held"); canvas.setPointerCapture?.(e.pointerId); }
    glass.tx = clamp(grab.gx + dx, 0, w); glass.ty = clamp(grab.gy + dy, 0, h); dirty = true; return;
  }
  if (body.dataset.mode === "hero" && e.pointerType === "mouse" && !opening && e.target === canvas) { glass.follow = true; glass.tx = e.clientX; glass.ty = e.clientY; dirty = true; }
});
const letGo = e => {
  if (grab && !grab.moved && e.type === "pointerup" && body.dataset.mode === "tour") { // a tap on a pink line opens it
    const x = (e.clientX - w / 2) / s.z + s.x - pad, y = (e.clientY - h / 2) / s.z + s.y - pad, { spans, lh } = wall.sheet;
    const i = finds.findIndex(f => (spans[f.s] || []).some(r => x > r.a - 4 && x < r.b + 4 && y > r.y - 3 && y < r.y + lh + 3)); if (i >= 0) show(i);
  }
  grab = null; glass.held = false; canvas.classList.remove("held");
};
addEventListener("pointerup", letGo); addEventListener("pointercancel", letGo);
addEventListener("keydown", e => { if (body.dataset.mode !== "tour" || e.target.tagName === "INPUT") return; if (e.key === "ArrowRight") show(place + 1); if (e.key === "ArrowLeft") show(place - 1); });
$("next").onclick = () => show(place + 1); $("prev").onclick = () => show(place - 1);
$("sample").onclick = () => { if (!own) start(); };
$("home").onclick = e => { e.preventDefault(); scrollTo({ top: 0, behavior: calm ? "auto" : "smooth" }); };

/* ------------------------------------------------------------ asking */
$("ask").addEventListener("submit", e => {
  e.preventDefault(); const q = $("question").value.trim(); if (!q || !finder) return;
  const hit = finder.find(q), kind = finds.find(f => f.s === hit.i)?.kind || (hit.kind > 0.2 ? hit.about : null);
  $("question").blur();
  if (!hit.sure) { answer = { nothing: true, s: focus, asked: true }; slip(answer); return; }
  answer = { s: hit.i, kind, asked: true }; place = Math.max(0, finds.findIndex(f => f.s === hit.i)); aim(answer); slip(answer);
});

/* ------------------------------------------------------------ your own contract */
function fresh() { own = true; s.head = 0; $("slip").classList.remove("show"); layOut(); home(); if (!calm) { s.open = 0; opening = { t: performance.now() }; } }
async function take(file) {
  try {
    $("ready").textContent = "Opening " + file.name;
    const { open } = await import("./files.js"), text = await open(file);
    load(text); if (contract.sentences.length < 3) throw new Error("There isn't enough text in that file to read.");
    fresh(); await start();
  } catch (e) { $("ready").textContent = e.message; $("score").textContent = e.message; }
}
$("open").onclick = $("open2").onclick = () => $("file").click();
$("file").onchange = () => { const f = $("file").files[0]; $("file").value = ""; if (f) take(f); };
let over = 0;
addEventListener("dragover", e => { e.preventDefault(); clearTimeout(over); body.classList.add("over"); over = setTimeout(() => body.classList.remove("over"), 180); });
addEventListener("drop", e => { e.preventDefault(); body.classList.remove("over"); const f = e.dataTransfer.files[0]; if (f) take(f); });
addEventListener("paste", e => { if (e.target.tagName === "INPUT") return; const t = e.clipboardData.getData("text"); if (t.length > 400) { load(t); fresh(); start(); } });

/* ------------------------------------------------------------ the record below */
function record() {
  if (!facts) return;
  $("markedLead").textContent = facts.lead;
  $("kinds").replaceChildren(...facts.kinds.map((k, i) => { const li = document.createElement("li"), a = document.createElement("span"), b = document.createElement("span"); li.style.setProperty("--p", k.found / k.of); li.style.setProperty("--i", i); a.textContent = CLAUSES[k.id].name; b.textContent = `${k.found} of ${k.of}`; li.append(a, b); return li; }));
  new IntersectionObserver((es, o) => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add("seen"); o.disconnect(); } }), { threshold: 0.2 }).observe($("kinds"));
  $("missList").replaceChildren(...facts.misses.map(m => { const li = document.createElement("li"), q = document.createElement("q"), p = document.createElement("span"); q.textContent = m.text; p.textContent = `Lawyers marked it as "${CLAUSES[m.kind].name}".`; li.append(q, p); return li; }));
}

const model = Reader.load().then(r => { reader = r; }).catch(e => { console.error(e); $("ready").textContent = "The model didn't load. Check your connection and reload the page."; });
fetch("facts.json").then(r => r.json()).then(f => { facts = f; record(); }).catch(() => {});
const [text, loupe, shadow, grain] = await Promise.all([fetch("sample.txt").then(r => r.text()), picture("img/loupe.webp"), picture("img/shadow.webp"), picture("img/grain.png"), document.fonts.load("900 expanded 50px Archivo"), document.fonts.load("500 50px Fine"), document.fonts.load("800 50px Fine")]);
load(text);
wall = new Wall(canvas, { paper: "#ffd314", ink: "#24128f", pink: "#ff2f7e", desk: "#1b0f5c" });
wall.fill("loupe", loupe, false, true); wall.fill("shadow", shadow, false, true); wall.fill("grain", grain, true, true);
resize(); addEventListener("resize", resize);
if (calm) body.classList.add("in"); else { opening = { t: performance.now() + 150 }; glass.x = w + s.r * 1.6; glass.y = h * 0.75; }
requestAnimationFrame(frame);
window.fineprint = { get quality() { return quality; }, s, glass, start, show, ask: q => { $("question").value = q; $("ask").requestSubmit(); }, get finds() { return finds; }, get finder() { return finder; }, get contract() { return contract; }, get reader() { return reader; }, model, take, load };
