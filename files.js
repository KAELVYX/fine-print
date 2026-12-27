// Opens a contract without sending it anywhere: PDF, Word or plain text, all read inside the page.

export async function open(file) {
  const name = file.name.toLowerCase();
  if (name.endsWith(".pdf") || file.type === "application/pdf") return pdf(await file.arrayBuffer());
  if (name.endsWith(".docx")) return docx(await file.arrayBuffer());
  if (/\.(txt|md|text)$/.test(name) || file.type.startsWith("text/")) return file.text();
  throw new Error("That file type isn't supported. Try a PDF, a Word file or plain text.");
}

async function pdf(data) {
  const lib = await import("./lib/pdf.min.mjs");
  lib.GlobalWorkerOptions.workerSrc = new URL("./lib/pdf.worker.min.mjs", import.meta.url).href;
  const doc = await lib.getDocument({ data, isEvalSupported: false }).promise, rows = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n), { items } = await page.getTextContent(), high = page.view[3] - page.view[1];
    let line = null;
    for (const it of items) { // gather the pieces of text that sit on one line
      if (!it.str && !it.hasEOL) continue;
      const y = it.transform[5], x = it.transform[4], size = Math.hypot(it.transform[2], it.transform[3]) || 10;
      if (!line || Math.abs(line.y - y) > size * 0.5) { line = { text: "", y, x, size, end: x, page: n, top: 1 - (y - page.view[1]) / high }; rows.push(line); }
      line.text += (line.text && x - line.end > size * 0.18 && !/\s$/.test(line.text) ? " " : "") + it.str; line.end = x + it.width;
    }
  }
  const lines = rows.map(r => ({ ...r, text: r.text.replace(/\s+/g, " ").trim() })).filter(r => r.text);
  // running heads and page numbers repeat near the edge of the page
  const seen = new Map(), key = r => r.text.replace(/\d+/g, "#");
  for (const r of lines) if (r.top < 0.09 || r.top > 0.91) seen.set(key(r), (seen.get(key(r)) || 0) + 1);
  const body = lines.filter(r => !((r.top < 0.09 || r.top > 0.91) && (seen.get(key(r)) > 2 || /^(page\s*)?[-–]?\s*\d+\s*[-–]?(\s*of\s*\d+)?$/i.test(r.text))));
  if (body.map(r => r.text).join("").length < 200) throw new Error("This PDF is a scan, so there's no text in it to read. Try one with selectable text.");
  const gaps = body.slice(1).map((r, i) => (r.page === body[i].page ? body[i].y - r.y : 0)).filter(g => g > 0).sort((a, b) => a - b), usual = gaps[gaps.length >> 1] || 12;
  let out = "";
  body.forEach((r, i) => {
    const last = body[i - 1];
    if (!last) { out = r.text; return; }
    const gap = r.page === last.page ? last.y - r.y : usual, ended = /[.;:!?)"”]$/.test(last.text);
    const numbered = /^(\(?[a-z0-9]{1,4}[.)]|\d+(\.\d+)+|article|section|schedule|exhibit)\s/i.test(r.text), shout = r.text === r.text.toUpperCase() && /[A-Z]{3}/.test(r.text);
    const titled = numbered && /^(\d+\.?|(article|section)\s+\w+\.?)\s+[A-Z][^.;:]{2,55}$/i.test(last.text) && last.text.length < 60; // "4. Liability" stands alone above "4.1 ..."
    const fresh = titled || gap > usual * 1.45 || gap < 0 || (numbered && ended) || (shout && ended) || (last.text === last.text.toUpperCase() && /[A-Z]{3}/.test(last.text) && !shout);
    out += fresh && (ended || gap > usual * 1.45 || shout || last.text.length < 60) ? "\n" + r.text : /[a-z]-$/.test(last.text) && /^[a-z]/.test(r.text) ? r.text : " " + r.text;
  });
  return out.replace(/([a-z])- ([a-z])/g, "$1$2");
}

async function docx(data) { // a .docx is a zip with the words in one XML file
  const v = new DataView(data), u8 = new Uint8Array(data);
  let end = data.byteLength - 22; while (end > 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  let at = v.getUint32(end + 16, true);
  for (let n = v.getUint16(end + 10, true); n > 0; n--) {
    const method = v.getUint16(at + 10, true), size = v.getUint32(at + 20, true), len = v.getUint16(at + 28, true), more = v.getUint16(at + 30, true) + v.getUint16(at + 32, true), start = v.getUint32(at + 42, true);
    if (new TextDecoder().decode(u8.subarray(at + 46, at + 46 + len)) === "word/document.xml") {
      const from = start + 30 + v.getUint16(start + 26, true) + v.getUint16(start + 28, true), raw = u8.subarray(from, from + size);
      const xml = method === 0 ? new TextDecoder().decode(raw) : await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).text();
      const page = new DOMParser().parseFromString(xml, "application/xml"), W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
      return [...page.getElementsByTagNameNS(W, "p")].map(p => [...p.getElementsByTagNameNS(W, "*")].map(e => (e.localName === "t" ? e.textContent : e.localName === "tab" || e.localName === "br" ? " " : "")).join("")).join("\n");
    }
    at += 46 + len + more;
  }
  throw new Error("This Word file couldn't be opened. Try saving it as a PDF.");
}
