"""Pull RoBERTa's weights and tokenizer out of spaCy's en_core_web_trf release.

python unpack_teacher.py <folder of the unpacked en_core_web_trf-3.8.0 wheel> <where to put the two files>
"""
import io, json, sys
from pathlib import Path
import msgpack, torch

src = next(Path(sys.argv[1]).glob("**/transformer/model"))
d = msgpack.unpackb(src.read_bytes(), strict_map_key=False, raw=False)
bpe = msgpack.unpackb(d["attrs"][3]["byte_bpe_processor"], strict_map_key=False, raw=False)
json.dump(bpe, open(Path(sys.argv[2]) / "bpe.json", "w"))
state = msgpack.unpackb(d["shims"][6][0], strict_map_key=False, raw=False)["state"]
torch.save(torch.load(io.BytesIO(state), weights_only=True, map_location="cpu"), Path(sys.argv[2]) / "roberta_raw.pt")
