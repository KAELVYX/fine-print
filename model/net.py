"""The reader: a small transformer with a phrase memory. reader.js repeats every step in the browser."""
import torch
import torch.nn as nn
import torch.nn.functional as F

L, D, H, W, T = 2, 128, 4, 256, 80  # layers, width, heads, hidden width, longest sentence
B = 16384  # slots for remembered phrases


def phrases(ids):
    """Every word, every pair and every "word _ word" skip, each sent to one of B slots."""
    one = (ids * 7919) % B
    two = (ids[:, :-1] * 31337 + ids[:, 1:] * 101 + 17) % B
    gap = (ids[:, :-2] * 15485863 + ids[:, 2:] * 211 + 5) % B
    return torch.cat([one, two, gap], 1), torch.cat([ids > 0, ids[:, 1:] > 0, ids[:, 2:] > 0], 1)


class Reader(nn.Module):
    def __init__(self, vectors, labels):
        super().__init__()
        g = lambda *s: nn.Parameter(torch.randn(*s) / s[0] ** 0.5)
        o, z = lambda n: nn.Parameter(torch.ones(n)), lambda n: nn.Parameter(torch.zeros(n))
        self.emb = nn.Parameter(torch.tensor(vectors))
        self.inp, self.pos = g(vectors.shape[1], D), nn.Parameter(torch.randn(T, D) * 0.02)
        for i in range(L):
            for n in "qkvo":
                setattr(self, f"{n}{i}", g(D, D))
            setattr(self, f"f{i}", g(D, W)); setattr(self, f"fb{i}", z(W))
            setattr(self, f"g{i}", g(W, D)); setattr(self, f"gb{i}", z(D))
            for n in "ab":
                setattr(self, f"n{n}{i}", o(D)); setattr(self, f"m{n}{i}", z(D))
        self.nz, self.mz = o(D), z(D)
        self.look = nn.Parameter(torch.zeros(D, labels))  # each kind of clause looks at its own words
        self.out, self.bias = nn.Parameter(torch.randn(labels, D) * 0.02), nn.Parameter(torch.full((labels,), -3.0))
        self.wide = nn.Parameter(torch.zeros(B, labels))

    def forward(self, ids, drop=0.0, noise=0.0):
        P = lambda n: getattr(self, n)
        dp = lambda x: F.dropout(x, drop, self.training)
        b, n = ids.shape
        mask = ids > 0
        e = F.embedding(ids, self.emb)
        if self.training and noise:
            e = e + noise * torch.randn_like(e)
        x = dp(e @ self.inp + self.pos[:n])
        for i in range(L):
            h = F.layer_norm(x, (D,), P(f"na{i}"), P(f"ma{i}"), 1e-5)
            q, k, v = ((h @ P(f"{m}{i}")).view(b, n, H, D // H).transpose(1, 2) for m in "qkv")
            y = F.scaled_dot_product_attention(q, k, v, mask[:, None, None, :], dropout_p=drop / 2 if self.training else 0.0)
            x = x + dp(y.transpose(1, 2).reshape(b, n, D) @ P(f"o{i}"))
            h = F.layer_norm(x, (D,), P(f"nb{i}"), P(f"mb{i}"), 1e-5)
            x = x + dp(F.relu(h @ P(f"f{i}") + P(f"fb{i}")) @ P(f"g{i}") + P(f"gb{i}"))
        x = F.layer_norm(x, (D,), self.nz, self.mz, 1e-5)
        w = (x @ self.look).masked_fill(~mask[..., None], -1e9).softmax(1)  # sentences x words x kinds
        deep = (torch.einsum("bnk,bnd->bkd", w, x) * self.out).sum(-1)
        at, on = phrases(ids)
        if self.training and drop:
            on = on & (torch.rand(on.shape) > 0.25)
        wide = (F.embedding(at, self.wide) * on[..., None]).sum(1) / mask.sum(1, keepdim=True).sqrt()
        return deep + wide + self.bias
