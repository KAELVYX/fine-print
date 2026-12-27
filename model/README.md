# Training the reader

Everything here runs on an ordinary computer without a graphics card, in about an hour and a half.

1. Get `CUADv1.json` and `test.json` from the [CUAD repository](https://github.com/TheAtticusProject/cuad) (inside `data.zip`) and put them in one folder.
2. `python prepare.py <that folder>` cuts the contracts into marked sentences and writes `/tmp/clauses.json`.
3. `python prepare_vectors.py` makes `vectors.npz`: the 14,000 most common words, 64 numbers each, shrunk from spaCy's `en_core_web_md` vectors.
4. `python unpack_teacher.py <the unpacked release> <folder>` takes the RoBERTa weights out of spaCy's `en_core_web_trf` release.
5. `python teacher.py 0 <folder>` and `python teacher.py 1 <folder>` train the teacher twice, each time on half of the contracts, and mark the other half.
6. `python train.py tune` learns with 60 contracts kept back and chooses how sure the model has to be for each kind of clause (`bars.json`).
7. `python train.py` learns from all 408 training contracts, scores the 102 test contracts once, and exports `reader.bin` and `reader.json`.
8. `python baseline.py` trains the simple word-counting model that the results are compared with.
9. `node facts.mjs` scores the exported model exactly as the browser runs it, and writes the numbers and the misses shown on the page.

Needs Python with `torch`, `transformers`, `tokenizers`, `spacy`, `scikit-learn` and `numpy`.
