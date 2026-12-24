# Embedded inference runtime

Titan links the llama.cpp inference engine into the native application through `tauri-plugin-llama-crab`.

No `llama-server` executable, model-server process, or loopback inference HTTP port is bundled or started. GGUF model weights are selected from Titan's local model library and loaded by the in-process engine at runtime.

Do not commit model weights or generated native binaries to this directory.
