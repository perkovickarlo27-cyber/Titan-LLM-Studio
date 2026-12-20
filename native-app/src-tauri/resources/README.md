# Bundled inference runtime

Release workflows place the platform-specific `llama-server` executable here before `tauri build`.
Do not commit model weights. The executable is built from the upstream llama.cpp source by the scripts in `/scripts`.
