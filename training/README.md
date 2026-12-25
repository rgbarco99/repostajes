# Entrenamiento del lector de siete segmentos

```bash
pip install "jax[cpu]" optax onnx opencv-python-headless pillow
python3 train.py 4200     # genera los displays al vuelo y guarda seg.pkl (media hora con 2 núcleos)
python3 export.py         # seg.onnx → public/ocr/segments.onnx
```

`shrink.py` es lo que se aplicó a los modelos PP-OCRv4 (paquete npm `@gutenye/ocr-models`): pesos en 16 bits y salida
limitada a caracteres latinos. Si cambia algún modelo, sube el número de `photo-reader-1` en `vite.config.ts`.
