# Titan LLM Studio — source and release status

## Current published baseline

- Published desktop release: **3.0.0-alpha.7**.
- Production download website: https://titan-llm-studio.pages.dev/
- The alpha.7 installer matrix includes Windows x86, x64 and ARM64; Linux x64 and ARM64; macOS Intel and Apple Silicon.
- The website's release manifest points to alpha.7 and requires published asset URLs plus SHA-256 checksums.

## Current source hardening branch

This branch is a source update that is not yet included in the alpha.7 installers or production website. It introduces:

- Titan-original warm editorial design tokens and responsive desktop layouts.
- Persistent dark/light themes on desktop and website.
- Normalized camelCase native telemetry and model payloads.
- Non-blocking hardware startup with explicit state fallbacks.
- Titan Core process controls and an in-app bounded runtime log viewer.
- Hidden child processes and Windows x64 Vulkan OpenSSL preflight with CPU fallback.
- Removal of external local model-server adapters and the old manifest scanner.
- Updated regression tests and release documentation.

The branch is under CI validation. It has not been merged, deployed to production or packaged as a new desktop release.

## Runtime design

Titan Core is the product-owned Rust supervisor. It manages GGUF storage, selects the model, launches a packaged inference worker, binds the worker to loopback on a random port, creates a per-session token, checks health, collects logs, streams tokens to the UI and cancels generations.

The underlying inference worker is built from upstream llama.cpp. Titan does not claim to have rewritten the transformer inference kernels. The runtime supervisor preflights the worker and uses CPU fallback when an optional GPU backend cannot start safely.

## Release matrix

| Platform | Architecture | Package | Published alpha.7 |
|---|---|---|---|
| Windows | x86 | NSIS EXE | Yes |
| Windows | x64 | NSIS EXE | Yes |
| Windows | ARM64 | NSIS EXE | Yes |
| Linux | x64 | AppImage + DEB | Yes |
| Linux | ARM64 | AppImage + DEB | Yes |
| macOS | Intel x64 | DMG | Yes |
| macOS | Apple Silicon ARM64 | DMG | Yes |

macOS signing/notarization remains a separate release-hardening requirement. Minimum CPU/RAM/storage requirements remain unpublished until measured against actual model workloads.
