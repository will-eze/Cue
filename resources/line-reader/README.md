`model.onnx` reads one line of printed English. It is PP-OCRv5 English mobile recognition by the
PaddlePaddle authors, unchanged (`inference.onnx` from
https://huggingface.co/PaddlePaddle/en_PP-OCRv5_mobile_rec_onnx, Apache 2.0, see LICENSE.txt).
`chars.json` is the character list from its `inference.yml`, with the blank first and the space last.
