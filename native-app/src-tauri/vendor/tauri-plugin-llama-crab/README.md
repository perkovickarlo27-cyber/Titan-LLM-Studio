# Vendored Tauri inference plugin

Titan vendors the command/plugin integration from [llama-crab](https://github.com/DominguesM/llama-crab), pinned to v0.1.8 under its upstream MIT license.

The plugin deliberately depends on the crates.io `llama-crab = 0.1.8` package instead of the upstream workspace's local path dependency. That lets Cargo unify the same engine package with Titan's target-specific features:
- Windows x64 and Linux x64: Vulkan.
- macOS Intel and Apple Silicon: Metal.
- Other targets: CPU.

Keep this attribution and license when updating the vendored plugin. Titan does not bundle or start a separate inference server.
