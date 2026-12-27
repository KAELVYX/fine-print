"""Choose the words the reader knows (from the training contracts) and shrink their pretrained vectors with PCA."""
import collections, json, re
import numpy as np, spacy
from wordfreq import top_n_list

KEEP, DIM = 14000, 64
rows = json.load(open("/tmp/clauses.json"))["rows"]
word = re.compile(r"[a-z]+|\d+|[$%]")
count = collections.Counter()
for t, _, test, _ in rows:
    if not test:
        count.update(w for w in word.findall(t.lower().replace("\u2019", "'").replace("'s", " s")) if not w.isdigit())
nlp = spacy.load("en_core_web_md", exclude=["parser", "ner", "tagger", "lemmatizer", "attribute_ruler", "tok2vec"])
special = ["<pad>", "<unk>", "0", "$", "%"]
vocab, seen = list(special), set(special)
for w in [w for w, c in count.most_common() if c >= 4] + top_n_list("en", 9000):
    if w not in seen and w.isascii() and len(vocab) < KEEP and nlp.vocab[w].has_vector:
        vocab.append(w)
        seen.add(w)
raw = np.stack([nlp.vocab[w].vector if nlp.vocab[w].has_vector else np.zeros(300) for w in vocab]).astype("float32")
raw[5:] /= np.linalg.norm(raw[5:], axis=1, keepdims=True)
mean = raw[5:].mean(0)
_, s, vt = np.linalg.svd(raw[5:] - mean, full_matrices=False)
vec = (raw - mean) @ vt[:DIM].T
vec /= vec[5:].std()
vec[:2] = 0
vec[2:5] = np.random.default_rng(0).normal(size=(3, DIM))
np.savez("vectors.npz", vocab=np.array(vocab), vec=vec.astype("float32"))
print(len(vocab), "words from", len(count), "seen;", round(sum(count[w] for w in seen) / sum(count.values()), 4), "of the text covered")
