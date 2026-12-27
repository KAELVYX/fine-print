"""Train the clause reader on contracts marked up by lawyers.

python train.py tune    learn from most of the training contracts, check on 60 kept back, choose the bars
python train.py         learn from all of them, score the 102 test contracts once, export reader.bin and reader.json

Add "plain" to either to train on the lawyers' marks alone, without the teacher's.
"""
import collections, json, math, os, re, sys, time
import numpy as np, torch, torch.nn.functional as F
import net

d = json.load(open("/tmp/clauses.json"))
LABELS, ROWS = d["labels"], d["rows"]
word = re.compile(r"[a-z]+|\d+|[$%]")


def words(t):
    return ["0" if w.isdigit() else w for w in word.findall(t.lower().replace("\u2019", "'").replace("'s", " s"))]


z = np.load("vectors.npz")
VOCAB = {w: i for i, w in enumerate(z["vocab"].tolist())}


def pack(rows):
    a = np.zeros((len(rows), net.T), np.int64)
    for j, r in enumerate(rows):
        r = [VOCAB.get(w, 1) for w in r][: net.T] or [1]
        a[j, : len(r)] = r
    return a


@torch.no_grad()
def score(m, X, bs=512):
    m.eval()
    size, out = (X > 0).sum(1), np.zeros((len(X), len(LABELS)), np.float32)
    order = np.argsort(size)
    for i in range(0, len(X), bs):
        j = order[i : i + bs]
        out[j] = torch.sigmoid(m(torch.tensor(X[j][:, : size[j].max()]))).numpy()
    return out


def report(P, Y, doc, full=False):
    """Per contract: when lawyers marked a clause of some kind, is our strongest line for it one they marked?"""
    top, alarms, asked, quiet = collections.Counter(), collections.Counter(), collections.Counter(), collections.Counter()
    by = collections.defaultdict(list)
    for i, t in enumerate(doc):
        by[t].append(i)
    for ix in by.values():
        ix = np.array(ix)
        for k, g in enumerate(LABELS):
            best = ix[P[ix, k].argmax()]
            if Y[ix, k].any():
                asked[g] += 1
                top[g] += int(Y[best, k] > 0 and P[best, k] > 0.5)
            else:
                quiet[g] += 1
                alarms[g] += int(P[best, k] > 0.5)
    a, b = sum(top.values()) / sum(asked.values()), sum(alarms.values()) / sum(quiet.values())
    if full:
        for g in LABELS:
            print(f"  {g:14s} found {top[g]:3d} of {asked[g]:3d}   false alarms {alarms[g]:3d} of {quiet[g]:3d}")
    return f"found {a:.1%} of marked clauses, false alarm on {b:.1%} of absent ones", sum(top.values()), sum(asked.values()), sum(alarms.values()), sum(quiet.values())


def fit(X, Y, steps, bs=128, lr=2.5e-3, seed=0, check=None):
    torch.manual_seed(seed)
    m = net.Reader(z["vec"], len(LABELS))
    rest = [v for k, v in m.named_parameters() if k not in ("emb", "wide")]
    opt = torch.optim.AdamW([{"params": rest, "lr": lr, "weight_decay": 0.03}, {"params": [m.emb], "lr": lr * 0.25, "weight_decay": 0.0}, {"params": [m.wide], "lr": lr * 4, "weight_decay": 0.01}])
    sch = torch.optim.lr_scheduler.LambdaLR(opt, lambda s: min((s + 1) / (steps / 12), 0.02 + 0.98 * 0.5 * (1 + math.cos(math.pi * s / steps))))
    ema, rng, t0 = {k: v.detach().clone() for k, v in m.named_parameters()}, np.random.default_rng(seed), time.time()
    yes, no = np.where((Y >= 0.35).any(1))[0], np.where(~(Y >= 0.35).any(1))[0]
    size = (X > 0).sum(1)
    cut = lambda ix: np.array_split(ix[np.argsort(size[ix] + rng.random(len(ix)))], 8)
    yes, no = cut(yes), cut(no)
    # rare kinds come up more often than they occur, so they get learned too
    rare = 1 / np.sqrt(Y.sum(0) + 1)
    weight = [((Y[g] * rare).max(1)) for g in yes]
    X, Yt = torch.tensor(X), torch.tensor(Y, dtype=torch.float32)
    for s in range(steps):
        g = rng.integers(8)
        i = np.concatenate([rng.choice(yes[g], bs // 2, p=weight[g] / weight[g].sum()), rng.choice(no[g], bs - bs // 2)])
        x = X[i][:, : int(size[i].max())]
        x = torch.where((torch.rand(x.shape) < 0.05) & (x > 1), 1, x)
        m.train()
        loss = F.binary_cross_entropy_with_logits(m(x, 0.1, 0.1), Yt[i] * 0.97 + 0.002, reduction="none").sum(-1).mean()
        opt.zero_grad(); loss.backward()
        torch.nn.utils.clip_grad_norm_(m.parameters(), 1.0)
        opt.step(); sch.step()
        with torch.no_grad():
            for k, v in m.named_parameters():
                ema[k].lerp_(v, 0.005)
        if s % 1000 == 999:
            note = ""
            if check:
                live = {k: v.detach().clone() for k, v in m.named_parameters()}
                m.load_state_dict(ema); note = check(m); m.load_state_dict(live)
            print(f"  step {s + 1} loss {loss.item():.3f} {time.time() - t0:.0f}s {note}", flush=True)
    m.load_state_dict(ema)
    return m


def load(kind):
    rows = [r for r in ROWS if (r[2] == 1) == (kind == "test")]
    X = pack([words(r[0]) for r in rows])
    Y = np.array([[g in r[1] for g in LABELS] for r in rows], np.float32)
    return X, Y, [r[3] for r in rows], rows


def bars(P, Y, low=0.25, high=0.9):
    """For each kind of clause, the score that best separates marked lines from the rest."""
    out = []
    for k in range(P.shape[1]):
        best = (0, 0.5)
        for b in np.arange(low, high, 0.025):
            hit = P[:, k] >= b
            tp = (hit & (Y[:, k] > 0)).sum()
            f = 2 * tp / max(1, hit.sum() + (Y[:, k] > 0).sum())
            if f > best[0] + 0.002:
                best = (f, float(b))
        out.append(round(best[1], 3))
    return out


def export(m, bar, path="../site/reader" if os.path.isdir("../site") else "../reader"):
    """One small file: 8-bit weights, one scale per row, plus a list of what's where."""
    p = {k: v.detach().numpy() for k, v in m.named_parameters()}
    blobs, index, at = [], {}, 0
    for k, v in p.items():
        if v.ndim == 2:
            s = np.abs(v).max(1, keepdims=True) / 127 + 1e-12
            q = np.clip(np.round(v / s), -127, 127).astype(np.int8).tobytes()
            raw = s.astype("<f4").tobytes() + q + b"\0" * ((-len(q)) % 4)
            index[k] = {"shape": v.shape, "at": at, "int8": True}
        else:
            raw = v.astype("<f4").tobytes()
            index[k] = {"shape": v.shape, "at": at}
        blobs.append(raw); at += len(raw)
    open(path + ".bin", "wb").write(b"".join(blobs))
    json.dump({"layers": net.L, "width": net.D, "heads": net.H, "hidden": net.W, "slots": net.B, "longest": net.T, "labels": LABELS, "bars": bar,
               "weights": sum(int(np.prod(np.shape(v))) for v in p.values()), "index": index, "words": " ".join(z["vocab"].tolist())},
              open(path + ".json", "w"), separators=(",", ":"))
    print("exported", round(at / 1e6, 2), "MB")


def soften(Y):
    """Blend the lawyers' marks with the teacher's opinion. Each half was marked by a teacher that never saw it."""
    T = Y.copy()
    for f in (0, 1):
        m = np.load(f"/tmp/marked{f}.npz")
        T[m["at"]] = 0.6 * Y[m["at"]] + 0.4 / (1 + np.exp(-m["P"]))
    return T


def record(P, Y, doc, bar):
    """Contract by contract: is our strongest line for a kind one that the lawyers marked too?"""
    by, kinds, clear, quiet = collections.defaultdict(list), [], 0, 0
    for i, t in enumerate(doc):
        by[t].append(i)
    for k, g in enumerate(LABELS):
        found = of = 0
        for ix in map(np.array, by.values()):
            best = ix[P[ix, k].argmax()]
            if Y[ix, k].any():
                of += 1
                found += int(Y[best, k] > 0 and P[best, k] >= bar[k])
            else:
                quiet += 1
                clear += int(P[best, k] < bar[k])
        kinds.append({"id": g, "found": found, "of": of})
    return kinds, clear, quiet


if __name__ == "__main__":
    torch.set_num_threads(int(os.environ.get("CORES", 4)))
    X, Y, doc, rows = load("train")
    tune, plain = "tune" in sys.argv, "plain" in sys.argv
    steps = next((int(a) for a in sys.argv if a.isdigit()), 5000)
    S = Y if plain else soften(Y)
    print(len(X), "training sentences from", len(set(doc)), "contracts", "with the teacher" if not plain else "without the teacher", flush=True)
    if tune:
        held = set(np.random.default_rng(1).permutation(sorted(set(doc)))[:60].tolist())
        a = np.array([t not in held for t in doc])
        Xd, Yd, dd = X[~a], Y[~a], [t for t in doc if t in held]
        m = fit(X[a], S[a], steps, check=lambda m: report(score(m, Xd), Yd, dd)[0])
        P = score(m, Xd)
        bar = bars(P, Yd)
        kinds, clear, quiet = record(P, Yd, dd, bar)
        print(f"kept-back contracts: found {sum(k['found'] for k in kinds)} of {sum(k['of'] for k in kinds)}, quiet on {clear} of {quiet}")
        if not plain:
            json.dump(bar, open("bars.json", "w"))
            torch.save(m.state_dict(), "/tmp/reader_dev.pt")
    else:
        m = fit(X, S, steps)
        Xt, Yt, dt, rt = load("test")
        P, bar = score(m, Xt), json.load(open("bars.json"))
        kinds, clear, quiet = record(P, Yt, dt, bar)
        found, of = sum(k["found"] for k in kinds), sum(k["of"] for k in kinds)
        print(f"test contracts: found {found} of {of} ({found / of:.1%}), quiet on {clear} of {quiet} ({clear / quiet:.1%})")
        if not plain:
            export(m, bar)
            np.savez("/tmp/test_scores.npz", P=P)
            json.dump({"found": found, "of": of, "clear": clear, "quiet": quiet, "contracts": len(set(dt)), "kinds": kinds}, open("/tmp/record.json", "w"))
            pick = [i for i in range(0, len(rt), len(rt) // 12)][:12] + [int(i) for i in np.where(Yt.any(1))[0][::400]]
            json.dump([{"text": rt[i][0], "p": [round(float(v), 5) for v in P[i]]} for i in pick], open("probe.json", "w"), indent=1)
