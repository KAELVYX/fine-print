"""The simplest thing that could work: count words and pairs of words, and weigh them. Shows what the network adds.

python baseline.py
"""
import numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import SGDClassifier
from joblib import Parallel, delayed
from train import LABELS, load, record, bars

_, Y, doc, rows = load("train")
_, Yt, dt, rt = load("test")
held = set(np.random.default_rng(1).permutation(sorted(set(doc)))[:60].tolist())
a = np.array([t not in held for t in doc])
v = TfidfVectorizer(ngram_range=(1, 2), min_df=3, sublinear_tf=True, max_features=200_000)
X, Xt = v.fit_transform([r[0] for r in rows]), v.transform([r[0] for r in rt])


def one(k, i):
    m = SGDClassifier(loss="log_loss", alpha=2e-6, max_iter=12, class_weight={0: 1, 1: 4}, random_state=0).fit(X[i], Y[i, k] > 0)
    return m.predict_proba(X[~a])[:, 1], m.predict_proba(Xt)[:, 1]


if __name__ == "__main__":
    dev = np.array([p for p, _ in Parallel(4)(delayed(one)(k, np.where(a)[0]) for k in range(len(LABELS)))]).T
    bar = bars(dev, Y[~a])
    P = np.array([p for _, p in Parallel(4)(delayed(one)(k, np.arange(len(rows))) for k in range(len(LABELS)))]).T
    kinds, clear, quiet = record(P, Yt, dt, bar)
    print(f"word counting: found {sum(k['found'] for k in kinds)} of {sum(k['of'] for k in kinds)}, quiet on {clear} of {quiet}")
