"""Measure recognition only, after warm-up. Never reads customer files."""
import random
import resource
import statistics
import sys
import time

from PIL import Image, ImageDraw, ImageFilter, ImageFont
from engine import tesseract, paddle


def sample(rows, seed, degraded):
    rng = random.Random(seed)
    page = Image.new("L", (1654, 2339), 255)
    draw = ImageDraw.Draw(page)
    font = ImageFont.truetype("DejaVuSans.ttf", 30)
    cells = {}
    for row in range(rows):
        amount = f"{rng.randrange(1000,9999999):,}.00".translate(str.maketrans(',.','.,'))
        description = rng.choice(["Compra en supermercado", "Pago de servicios",
                                  "Transferencia recibida", "Abono a cuenta"])
        for column, value in enumerate([f"{row%28+1:02}/10/2026", description, amount]):
            draw.text(([80, 400, 1150][column], 80+row*47), value, font=font, fill=0)
            cells[row, column] = value
    if degraded:
        page = page.filter(ImageFilter.GaussianBlur(1.45)).rotate(0.7, fillcolor=255)
    return page, cells


def score(boxes, cells):
    found = {}
    for box in sorted(boxes, key=lambda item: item["x"]):
        row = round((box["y"]+box["height"]/2-97)/47)
        column = 0 if box["x"] < 350 else 1 if box["x"] < 1100 else 2
        found.setdefault((row, column), []).append(box["text"])
    matches = [key for key in cells if " ".join(found.get(key, [])) == cells[key]]
    return len(matches), sum(column == 2 for _, column in matches)


recognize = {"tesseract": tesseract, "paddle": paddle}[sys.argv[1]]()
list(recognize(sample(12, 10, False)[0]))
for rows, degraded in [(12, False), (45, False), (45, True)]:
    cpu, elapsed = [], []
    exact = amounts = 0
    for seed in range(5):
        page, cells = sample(rows, seed, degraded)
        start, wall = time.process_time(), time.monotonic()
        boxes = list(recognize(page))
        cpu.append(time.process_time()-start)
        elapsed.append(time.monotonic()-wall)
        matched, numbers = score(boxes, cells)
        exact += matched
        amounts += numbers
    print(rows, degraded, "cells", exact, "/", rows*15, "amounts", amounts, "/", rows*5,
          "cpu", round(statistics.mean(cpu), 3), "p50", round(statistics.median(elapsed), 3),
          "p95", round(max(elapsed), 3), "peak KiB", resource.getrusage(resource.RUSAGE_SELF).ru_maxrss, flush=True)
