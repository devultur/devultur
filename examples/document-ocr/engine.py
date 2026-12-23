"""Local example. One PGM on stdin, only recognized boxes on stdout."""
import json
import os
import sys

from PIL import Image


def tesseract():
    import tesserocr as tess

    engine = tess.PyTessBaseAPI(path=os.environ["TESSDATA_PREFIX"], lang="spa", psm=6)

    def recognize(image):
        engine.SetImage(image)
        engine.Recognize()
        iterator = engine.GetIterator()
        level = tess.RIL.WORD
        while iterator and not iterator.Empty(level):
            left, top, right, bottom = iterator.BoundingBox(level)
            yield dict(text=iterator.GetUTF8Text(level), x=left, y=top,
                       width=right-left, height=bottom-top,
                       confidence=iterator.Confidence(level)/100)
            if not iterator.Next(level):
                break

    return recognize


def paddle():
    import cv2
    import numpy as np
    from rapidocr import RapidOCR

    cv2.setNumThreads(1)
    engine = RapidOCR(params={
        "Global.log_level": "critical",
        "EngineConfig.onnxruntime.intra_op_num_threads": 1,
        "EngineConfig.onnxruntime.inter_op_num_threads": 1,
    })

    def recognize(image):
        result = engine(np.asarray(image.convert("RGB")), use_cls=False)
        if result.boxes is None:
            return
        for box, text, score in zip(result.boxes, result.txts, result.scores):
            left, top = box.min(axis=0).astype(int)
            right, bottom = box.max(axis=0).astype(int)
            yield dict(text=text, x=int(left), y=int(top), width=int(right-left),
                       height=int(bottom-top), confidence=float(score))

    return recognize


if __name__ == "__main__":
    recognize = {"tesseract": tesseract, "paddle": paddle}[sys.argv[1]]()
    with Image.open(sys.stdin.buffer) as image:
        json.dump(list(recognize(image)), sys.stdout)
