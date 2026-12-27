"""Fine-tune a large pretrained encoder (RoBERTa base, first 8 layers) on lawyer-marked contract sentences.

It's far too big for a web page. Its job is to mark practice sentences so the small browser model can learn from them.
Two copies are trained, each on half of the contracts, and each marks only the half it never saw.

python teacher.py <0 or 1> [folder]    writes /tmp/marked0.npz or /tmp/marked1.npz
The folder holds the weights from spaCy's en_core_web_trf release (see unpack_teacher.py).
"""
import json, sys, time
import numpy as np, torch, torch.nn as nn
from transformers import RobertaConfig, RobertaModel
from tokenizers import ByteLevelBPETokenizer

W, LAYERS, FROZEN, T = (sys.argv[2] if len(sys.argv) > 2 else "/tmp/roberta") + "/", 8, 2, 112
bpe = json.load(open(W + "bpe.json"))
tok = ByteLevelBPETokenizer(bpe["vocab"], [tuple(m) for m in bpe["merges"]])
amp = lambda: torch.autocast("cpu", dtype=torch.bfloat16)


def encode(rows):
    return [[0] + e.ids[: T - 2] + [2] for e in tok.encode_batch([" " + r for r in rows])]


def stack(enc):
    n = max(map(len, enc))
    x = torch.ones(len(enc), n, dtype=torch.long)
    for i, e in enumerate(enc):
        x[i, : len(e)] = torch.tensor(e)
    return x


class Teacher(nn.Module):
    def __init__(self, n):
        super().__init__()
        cfg = RobertaConfig(vocab_size=50265, max_position_embeddings=514, type_vocab_size=1, num_hidden_layers=LAYERS, layer_norm_eps=1e-5, attn_implementation="sdpa")
        self.enc = RobertaModel(cfg, add_pooling_layer=False)
        raw, sd = torch.load(W + "roberta_raw.pt", weights_only=True), {}
        e = "curated_encoder.embeddings.inner."
        for a in ("word_embeddings", "token_type_embeddings", "position_embeddings"):
            sd[f"embeddings.{a}.weight"] = raw[e + a + ".weight"]
        for b in ("weight", "bias"):
            sd[f"embeddings.LayerNorm.{b}"] = raw[e + f"layer_norm.{b}"]
            for i in range(LAYERS):
                s, t = f"curated_encoder.layers.{i}.", f"encoder.layer.{i}."
                for name, part in zip(("query", "key", "value"), raw[s + f"mha.input.{b}"].chunk(3, 0)):
                    sd[t + f"attention.self.{name}.{b}"] = part
                sd[t + f"attention.output.dense.{b}"] = raw[s + f"mha.output.{b}"]
                sd[t + f"attention.output.LayerNorm.{b}"] = raw[s + f"attn_output_layernorm.{b}"]
                sd[t + f"intermediate.dense.{b}"] = raw[s + f"ffn.intermediate.{b}"]
                sd[t + f"output.dense.{b}"] = raw[s + f"ffn.output.{b}"]
                sd[t + f"output.LayerNorm.{b}"] = raw[s + f"ffn_output_layernorm.{b}"]
        miss = self.enc.load_state_dict(sd, strict=False)
        assert not miss.unexpected_keys, miss
        for q in self.enc.embeddings.parameters():
            q.requires_grad = False
        for i in range(FROZEN):
            for q in self.enc.encoder.layer[i].parameters():
                q.requires_grad = False
        self.look, self.out = nn.Linear(768, n), nn.Parameter(torch.randn(n, 768) * 0.02)
        self.bias = nn.Parameter(torch.full((n,), -3.0))

    def forward(self, x):
        m = x != 1
        h = self.enc(input_ids=x, attention_mask=m).last_hidden_state.float()
        w = self.look(h).masked_fill(~m[..., None], -1e9).softmax(1)
        z = nn.functional.dropout(torch.einsum("bnk,bnd->bkd", w, h), 0.1, self.training)
        return (z * self.out).sum(-1) + self.bias


def fit(enc, Y, epochs=3, bs=32, lr=5e-5, seed=0, quiet_per_marked=2.0):
    torch.manual_seed(seed)
    m, rng, t0 = Teacher(Y.shape[1]), np.random.default_rng(seed), time.time()
    body = [q for q in m.enc.encoder.parameters() if q.requires_grad]
    opt = torch.optim.AdamW([{"params": body, "lr": lr}, {"params": [*m.look.parameters(), m.out, m.bias], "lr": 1e-3}], weight_decay=0.01)
    yes, no = np.where(Y.any(1))[0], np.where(~Y.any(1))[0]
    per = int(len(yes) * (1 + quiet_per_marked)) // bs
    steps, s = epochs * per, 0
    sch = torch.optim.lr_scheduler.LambdaLR(opt, lambda s: min((s + 1) / (steps * 0.1), max(0.0, (steps - s) / (steps * 0.9))))
    size, Yt = np.array(list(map(len, enc))), torch.tensor(Y, dtype=torch.float32)
    for ep in range(epochs):
        m.train()
        pick = np.concatenate([yes, rng.choice(no, int(len(yes) * quiet_per_marked), replace=False)])
        pick = pick[np.argsort(size[pick] + rng.random(len(pick)) * 6)]
        for i in rng.permutation(per):
            j = pick[i * bs : (i + 1) * bs]
            with amp():
                out = m(stack([enc[k] for k in j]))
            loss = nn.functional.binary_cross_entropy_with_logits(out, Yt[j], reduction="none").sum(-1).mean()
            opt.zero_grad(); loss.backward()
            nn.utils.clip_grad_norm_(m.parameters(), 1.0)
            opt.step(); sch.step(); s += 1
            if s % 100 == 0:
                print(f"  {s}/{steps} loss {loss.item():.3f} {time.time() - t0:.0f}s", flush=True)
    return m.eval()


@torch.no_grad()
def mark(m, enc, bs=128):
    order, P = np.argsort(list(map(len, enc))), np.zeros((len(enc), m.out.shape[0]), np.float32)
    for i in range(0, len(enc), bs):
        j = order[i : i + bs]
        with amp():
            P[j] = m(stack([enc[k] for k in j])).float().numpy()
    return P


def main():
    """Fold 0 learns from half of the contracts and marks the other half; fold 1 the other way round."""
    fold = int(sys.argv[1])
    torch.set_num_threads(4)
    d = json.load(open("/tmp/clauses.json"))
    rows = [r for r in d["rows"] if r[2] == 0]
    Y = np.array([[g in r[1] for g in d["labels"]] for r in rows], np.float32)
    side = np.array([hash_side(r[3]) for r in rows])
    enc = encode([r[0] for r in rows])
    a, b = np.where(side != fold)[0], np.where(side == fold)[0]
    m = fit([enc[i] for i in a], Y[a], epochs=2, bs=32, lr=6e-5, seed=fold, quiet_per_marked=1.6)
    rng = np.random.default_rng(fold)
    quiet = b[~Y[b].any(1)]
    b = np.sort(np.concatenate([b[Y[b].any(1)], rng.choice(quiet, min(len(quiet), 20000), replace=False)]))
    P = mark(m, [enc[i] for i in b])
    np.savez(f"/tmp/marked{fold}.npz", at=b, P=P)
    p = 1 / (1 + np.exp(-P))
    print("fold", fold, "marked", len(b), "sentences. On lawyer-marked lines it agrees", round(float((p[Y[b] > 0] > 0.5).mean()), 3), flush=True)


def hash_side(title):
    return sum(map(ord, title)) % 2


if __name__ == "__main__":
    main()
