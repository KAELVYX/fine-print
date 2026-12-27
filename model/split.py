"""Cut a contract into sentences. split.js repeats this in the browser."""
import re

ABBR = re.compile(r"(?:\b(?:Inc|Corp|Ltd|Co|No|Nos|Sec|Art|Mr|Mrs|Ms|Dr|vs|St|Ave|U\.S|e\.g|i\.e|etc|approx|al|Jr|Sr|Exh|Para|cf)|\b[A-Z]|\b\d+)\.$")


def sentences(text):
    """-> [(start, end)] into the text"""
    out, start = [], 0
    for m in re.finditer(r"[.;:?!][\"')\u201d\u2019]*\s+|\n\s*\n", text):
        piece = text[start : m.start() + 1].rstrip()
        mark = text[m.start()]
        nxt = text[m.end() : m.end() + 1]
        if mark == "." and (ABBR.search(piece[-12:]) or not (nxt.isupper() or nxt in "(\"\u201c0123456789[")):
            continue
        if mark == ":" and m.end() - start < 260:
            continue
        if mark == ";" and m.end() - start < 90:
            continue
        out.append((start, m.end()))
        start = m.end()
    if start < len(text):
        out.append((start, len(text)))
    final = []
    for a, b in out:  # very long ones are cut at commas or "and", so each piece fits the model
        while len(text[a:b].split()) > 75:
            words = [m.end() for m in re.finditer(r"\S+\s*", text[a:b])]
            lo, hi = words[34], words[69]
            cut = max([m.end() for m in re.finditer(r"[,;]\s+|\)\s+", text[a:b]) if lo < m.end() <= hi] or [hi])
            final.append((a, a + cut))
            a += cut
        if text[a:b].strip():
            final.append((a, b))
    return final
