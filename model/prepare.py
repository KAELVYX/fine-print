"""Turn CUAD's lawyer-marked contracts into labelled sentences.

python prepare.py <folder with CUADv1.json and test.json>     writes /tmp/clauses.json
"""
import collections, json, random, re, sys
from split import sentences

src = sys.argv[1]
GROUPS = {
    "renewal": ["Renewal Term", "Notice Period To Terminate Renewal"], "ends": ["Expiration Date"], "walk_away": ["Termination For Convenience"],
    "cap": ["Cap On Liability"], "no_cap": ["Uncapped Liability"], "penalty": ["Liquidated Damages"], "non_compete": ["Non-Compete"],
    "no_poach": ["No-Solicit Of Employees", "No-Solicit Of Customers"], "exclusive": ["Exclusivity"], "ip_goes": ["Ip Ownership Assignment"],
    "forever": ["Irrevocable Or Perpetual License"], "no_transfer": ["Anti-Assignment"], "takeover": ["Change Of Control"], "minimum": ["Minimum Commitment"],
    "share": ["Revenue/Profit Sharing"], "audit": ["Audit Rights"], "insurance": ["Insurance"], "law": ["Governing Law"], "after": ["Post-Termination Services"],
    "warranty": ["Warranty Duration"], "hush": ["Non-Disparagement"], "no_sue": ["Covenant Not To Sue"], "first_refusal": ["Rofr/Rofo/Rofn"], "price": ["Price Restrictions", "Most Favored Nation"],
}
of = {c: g for g, cs in GROUPS.items() for c in cs}
docs = json.load(open(src + "/CUADv1.json"))["data"]
test = {x["title"] for x in json.load(open(src + "/test.json"))["data"]}
out, count = [], collections.Counter()
for x in docs:
    p = x["paragraphs"][0]
    text = p["context"]
    marks = []
    for q in p["qas"]:
        g = of.get(q["id"].split("__")[-1])
        if g:
            marks += [(a["answer_start"], a["answer_start"] + len(a["text"]), g) for a in q["answers"]]
    for a, b in sentences(text):
        hit = set()
        for s, e, g in marks:
            both = min(b, e) - max(a, s)
            if both > 0 and (both > 0.5 * (b - a) or both > 0.6 * (e - s)):
                hit.add(g)
        t = re.sub(r"\s+", " ", text[a:b]).strip()
        if len(t.split()) < 4:
            continue
        for g in hit:
            count[g, x["title"] in test] += 1
        out.append([t, sorted(hit), int(x["title"] in test), x["title"]])
json.dump({"labels": list(GROUPS), "rows": out}, open("/tmp/clauses.json", "w"))
n = len(out)
print(n, "sentences,", sum(1 for r in out if r[1]), "marked,", sum(r[2] for r in out), "in test contracts")
print({g: (count[g, False], count[g, True]) for g in GROUPS})
