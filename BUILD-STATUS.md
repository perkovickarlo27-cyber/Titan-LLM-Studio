# Titan LLM Studio 3.0.0-alpha.8 — release candidate build status

## Current source candidate
Source packages target **v3.0.0-alpha.8**. The public download manifest deliberately remains on alpha.7 until the new installers and SHA-256 sidecars are published and synchronized.

## Published release

GitHub Release **v3.0.0-alpha.7** is published with real installer packages and SHA-256 sidecars for all seven desktop targets.

| Platform | Package | Published size |
|---|---|---:|
| Windows x86 | NSIS EXE | 9.2 MB |
| Windows x64 | NSIS EXE | 18.4 MB |
| Windows ARM64 | NSIS EXE | 9.0 MB |
| Linux x64 | AppImage + DEB | 104.6 MB + 30.6 MB |
| Linux ARM64 | AppImage + DEB | 88.8 MB + 15.3 MB |
| macOS Intel x64 | DMG | 25.0 MB |
| macOS Apple Silicon ARM64 | DMG | 23.7 MB |

Release assets are published separately from the source tree:
https://github.com/perkovickarlo27-cyber/Titan-LLM-Studio/releases/tag/v3.0.0-alpha.7

## Included in the source

- Static download website with conservative OS/CPU architecture detection and manual platform selection.
- Release manifest with exact platform assets, SHA-256 values and package sizes.
- Monochrome responsive website, brand intro and reduced-motion handling.
- Transparent Titan brand mark, social preview and website asset credits.
- Tauri 2 desktop frontend and Rust backend.
- Local GGUF model discovery/import, Hugging Face public model discovery and a managed llama.cpp inference runtime.
- Hardware inventory, CPU fallback and runtime device enumeration.
- Project browsing and file tools scoped to the selected project.
- Local conversation history and Titan Memory.
- Build scripts and GitHub Actions release automation.

## Runtime backend matrix

| Platform | Runtime support built by CI |
|---|---|
| Windows x86 | CPU |
| Windows x64 | CPU fallback + Vulkan |
| Windows ARM64 | CPU |
| Linux x64 | CPU fallback + Vulkan |
| Linux ARM64 | CPU |
| macOS Intel x64 | CPU fallback + Metal |
| macOS Apple Silicon ARM64 | CPU fallback + Metal |

The application must not report GPU inference as active merely because an adapter is detected. It checks whether the bundled runtime enumerates a matching usable device and retains CPU fallback where configured.

## Newer source features (not in the published alpha.7 installer)

The current source branch adds:
- side-by-side current/proposed file review for creates and edits;
- one-time native approval token bound to the exact proposal SHA-256, with an original-file hash recheck before applying;
- backup history with unique sessions, integrity metadata, a bounded hash scan, and restore that verifies the selected backup and backs up the current version first;
- a benchmark with one warm-up, streamed TTFT, separate prompt/generation throughput and median/p95 latency;
- a safe Markdown renderer for headings, lists, tables, blockquotes, fenced code and HTTP(S) links, with raw HTML escaped;
- incremental streaming updates that do not re-render the full chat history for every token;
- VRAM-aware GPU selection that reserves memory and uses CPU fallback when the estimate is unknown or does not fit.

These features require a later release and are not included in the already-published alpha.7 installers. The implementation PR must pass frontend, Rust and regression checks before merge/release.

## Not shipped yet

- General-purpose terminal/shell execution sandbox. The pending source branch has only a fixed allowlist of Node/Cargo project tasks behind explicit approval; those tasks execute project code under the user account and are not an OS sandbox. They are not included in the published alpha.7 installer.
- Browser Use and Desktop Computer Use.
- macOS/Linux desktop-control adapters.
- Windows Authenticode signing.
- Apple code signing and notarization.
- Automatic updater and rollback.
- Full cross-platform end-user installer smoke tests.
- Standardized benchmark suite across multiple hardware configurations.

Computer Use is planned as a staged roadmap: local isolated Browser Use, then permission-scoped Windows Desktop Use, followed by macOS/Linux adapters after platform testing. Text-only models must not be represented as vision models.

## Hardware requirements

Minimum CPU, RAM, VRAM and storage requirements remain unpublished. They must be established by testing actual installers and representative GGUF models on supported devices. Model size, quantization, context length and KV cache affect memory use.

## Verification

The repository's Node test suite checks platform matching, release-manifest safety, website metadata, desktop source contracts, model metadata and native architecture expectations. The release workflow additionally runs a production frontend build, Linux `cargo check` and Rust unit tests before its per-platform jobs. Each installer still needs OS/CPU-matched smoke testing after installation.

## Signing

The published macOS packages are not signed/notarized through the current workflow. Do not claim Authenticode or Apple signing until actual signatures are present and verified.
