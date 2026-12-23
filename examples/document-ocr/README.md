# OCR for `extractPdfText`

Reads scanned PDFs on your own machine with Tesseract or PaddleOCR, and measures both. Every document
is made up by the scripts. Nothing is downloaded or sent while they run.

- `local.mts`: an `ocr` callback that starts a process per page.
- `engine.py`: the two engines, each reading a PGM image from stdin.
- `tables.mts`: from a scanned PDF to table cells, through `extractPdfText` and `reconstructPdfTable`.
- `benchmark.py`: recognition alone, with CPU time and memory.

```sh
pnpm install && pnpm --filter @devultur/core build
uv venv --python 3.12 .venv && . .venv/bin/activate
uv pip install pillow tesserocr rapidocr onnxruntime
mkdir -p .venv/models
curl -L -o .venv/models/spa.traineddata https://github.com/tesseract-ocr/tessdata/raw/4.1.0/spa.traineddata
export TESSDATA_PREFIX="$PWD/.venv/models" OMP_THREAD_LIMIT=1 OPENBLAS_NUM_THREADS=1

node examples/document-ocr/tables.mts tesseract,paddle
python examples/document-ocr/benchmark.py tesseract
python examples/document-ocr/benchmark.py paddle
```

It needs Node.js 24 and the DejaVu Sans font.

## Results

Three pages of 45 movements per scenario, 14 points apart, with date, description, debit and credit. An amount counts
when it is exact, spaces aside, and in its own column. The columns are found, not given. Measured on December 22,
2026 with Tesseract 5.5.4 and PP-OCRv6 through RapidOCR.

| Scan | Tesseract, standard model | Tesseract, fast model | PaddleOCR |
|---|---:|---:|---:|
| 200 dpi | 134/135 | 134/135 | 135/135 |
| Tilted 0.7° | 134/135 | 129/135 | 135/135 |
| Tilted 2° | 134/135 | 134/135 | 135/135 |
| Blurred | 135/135 | 135/135 | 135/135 |
| With a digital header | 134/135 | 134/135 | 135/135 |
| 150 dpi | 126/135 | 121/135 | 135/135 |
| Tilted 1.5°, one word per cell | 134/135 | 133/135 | 135/135 |
| Tilted -3°, one word per cell | 121/135 | 134/135 | 135/135 |
| Tilted 2°, columns close together | 135/135 | 135/135 | 135/135 |
| Spaces between thousands | 135/135 | 135/135 | 135/135 |
| The same, monospaced font | 131/135 | 135/135 | 135/135 |
| Minus signs apart, monospaced font | 129/135 | 128/135 | 135/135 |

Every row was found in all of them. The misread amounts have a separator changed
(`3.894.325,16` → `3.894,325,16`) or a digit added, which a check against the balance catches.

| Recognition of a page with 45 movements | Tesseract, fast model | PaddleOCR |
|---|---:|---:|
| CPU time | 0.65 s | 7.8 s |
| Peak memory | 89 MB | 976 MB |

Start with Tesseract, and read again with PaddleOCR the pages whose amounts do not add up. These are
clean synthetic pages: photos, stamps and faint prints do worse, so measure with your own documents.
