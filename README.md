# Model files for Dictate

This branch holds the files the Dictate plugin downloads for its engine
"On this computer, no install". The plugin itself is on the `main` branch.

Nothing here was changed. The files are copies from the TinyASR project:

- Code and WebAssembly build: https://github.com/dkaraush/tinyasr at commit `c2e03f26442ab2e4b9e14c3919a85eede2f86d84`
- Model page: https://huggingface.co/TelegramMessenger/TinyASR at revision `0b8ad96c026b90e3d47e20fa2b3d7b0c87a68239`

| File here | From upstream |
| --- | --- |
| `tinyasr/tinyasr.wasm` | `web/tinyasr.wasm` |
| `tinyasr/silero_vad.onnx` | `models/silero_vad.onnx.gz`, unzipped |
| `tinyasr/en-es-it-pt.tzf.part00` to `part08` | `models/en-es-it-pt.tzf.gz`, unzipped and cut into pieces of 4 MiB |

The model is cut into pieces because a Buzz plugin can download at most 16 MiB
in one request. Joined in order, the pieces are the unzipped upstream file.
`tinyasr/files.json` lists every file with its size and SHA-256; the plugin
checks each one after downloading it.

## Licences

- TinyASR, its WebAssembly build and its models: Apache License 2.0, see
  `licenses/TINYASR-LICENSE-Apache-2.0.txt`.
- Silero VAD (`silero_vad.onnx`): MIT, see `licenses/SILERO-VAD-LICENSE-MIT.txt`.
