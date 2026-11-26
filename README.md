---
title: tiny-ava
emoji: 🎙️
colorFrom: yellow
colorTo: red
sdk: static
app_file: index.html
pinned: false
license: cc-by-4.0
short_description: 4.5M Persian TTS running 100% in your browser (~29 MB)
---

# tiny-ava

Ultra-fast **4.5M-parameter** Persian (Farsi) text-to-speech running **100% inside your browser** via ONNX Runtime Web (WebAssembly). Nothing is sent to a server.

- **Bundle size:** ~29 MB total (`20.4 MB` `tiny-ava-parisa.onnx` + `8.4 MB` int8 `persian-g2p-tiny` ONNX), cached locally in your browser after the first download.
- **Model repo:** [`mehdi-hf/tiny-ava`](https://huggingface.co/mehdi-hf/tiny-ava) (CC BY 4.0)
- **G2P model:** [`mehdi-hf/persian-g2p-tiny`](https://huggingface.co/mehdi-hf/persian-g2p-tiny) (MIT)
