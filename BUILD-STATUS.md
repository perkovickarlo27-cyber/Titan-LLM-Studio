# Titan LLM Studio 12.0.0 — desktop release candidate

## Candidate source

- Version metadata targets **12.0.0** across the root project, native package, Cargo crate and Tauri bundle.
- The candidate is built from the latest changes on `main`.
- The previous merged desktop quality gate passed. The 12.0.0 release pipeline must still complete all seven platform builds before this version is considered published.

## Changes in this candidate

- Refined monochrome desktop and website layouts, spacing and motion.
- Expanded bounded local GGUF discovery across common user folders and model caches.
- Improved MCP configuration/status integration and local tool visibility.
- Retained the embedded llama.cpp runtime, CPU fallback, Vulkan/Metal target builds, native project tools and safety/approval checks.

## Required publication gates

- Source regression tests and syntax checks.
- Linux native runtime compilation and Rust tests.
- Windows x86/x64/ARM64, Linux x64/ARM64 and macOS Intel/Apple Silicon builds.
- Per-platform build diagnostics even on failed targets.
- Correct installer names, expected architecture and SHA-256 sidecars.
- GitHub Release `v12.0.0` with every required installer.
- Website release manifest synchronized from the actual release assets, then deployed to Cloudflare Pages.

## Published release

Until the workflow completes successfully, the last verified stable release remains **v11.0.0**. Do not change the website manifest to v12.0.0 or advertise 12.0.0 installers as downloadable before the real artifacts and checksum sidecars exist.

## Runtime backend matrix

| Platform | Runtime support built by CI |
|---|---|
| Windows x86 | CPU |
| Windows x64 | CPU fallback + Vulkan |
| Windows ARM64 | CPU |
| Linux x64 | CPU |
| Linux ARM64 | CPU |
| macOS Intel x64 | CPU fallback + Metal |
| macOS Apple Silicon ARM64 | CPU fallback + Metal |

## Signing

Windows Authenticode signing and Apple code signing/notarization are not configured. The macOS packages may display Gatekeeper warnings.
