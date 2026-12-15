"""Exports the two Polish models that find the world wiki pages a line is about, to ONNX int8 for the CPU.

- sdadas/mmlw-retrieval-roberta-base: sentence embeddings, compares a line with every page (title, aliases, summary).
- sdadas/polish-reranker-base-ranknet: a cross-encoder that rereads the line against the few best pages and decides which are really meant.

Output: models/wiki/retrieval and models/wiki/reranker (model.onnx and tokenizer.json each), the folder the voice service reads as WIKI_MODELS_DIR. Both models are Apache-2.0.

Usage (from services/voice): uv run --with "optimum[onnxruntime]>=1.23" --with transformers python scripts/export_wiki_models.py [--out DIR]
"""

import argparse
import shutil
import tempfile
from pathlib import Path

from optimum.onnxruntime import ORTModelForFeatureExtraction, ORTModelForSequenceClassification, ORTQuantizer
from optimum.onnxruntime.configuration import AutoQuantizationConfig
from transformers import AutoTokenizer

ROOT = Path(__file__).resolve().parents[3]
MODELS = [
    ("retrieval", "sdadas/mmlw-retrieval-roberta-base", ORTModelForFeatureExtraction),
    ("reranker", "sdadas/polish-reranker-base-ranknet", ORTModelForSequenceClassification),
]


def export(name: str, repo: str, kind, out: Path) -> None:
    target = out / name
    target.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        kind.from_pretrained(repo, export=True).save_pretrained(f"{tmp}/fp32")
        # Dynamic int8 for AVX2: a quarter of the size and about twice as fast on the CPU, with the same pages found in our tests.
        ORTQuantizer.from_pretrained(f"{tmp}/fp32").quantize(
            save_dir=f"{tmp}/int8", quantization_config=AutoQuantizationConfig.avx2(is_static=False, per_channel=False)
        )
        shutil.copy(f"{tmp}/int8/model_quantized.onnx", target / "model.onnx")
    AutoTokenizer.from_pretrained(repo).backend_tokenizer.save(str(target / "tokenizer.json"))
    print(f"{name}: {target}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--out", type=Path, default=ROOT / "models" / "wiki")
    args = parser.parse_args()
    for name, repo, kind in MODELS:
        export(name, repo, kind, args.out)


if __name__ == "__main__":
    main()
