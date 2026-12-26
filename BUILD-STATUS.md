# Titan LLM Studio — release status

## Latest published release

- **Published:** v12.0.0 on December 26, 2026.
- **GitHub Release:** https://github.com/perkovickarlo27-cyber/Titan-LLM-Studio/releases/tag/v12.0.0
- **Production website:** https://titan-llm-studio.pages.dev/

## Current patch candidate: v12.0.1

- Installer recovery: embed the WebView2 bootstrapper instead of downloading it as a separate installer step.
- Desktop recovery: isolate startup service failures so one unavailable service no longer prevents the workspace from opening.
- Diagnostics: add local hardware/model/MCP/download/Computer Use checks and a privacy-safe report.
- Release quality: add a real Windows x64 NSIS install/uninstall smoke test before the installer artifact can be published.
- **Status:** not published until the complete multi-platform workflow and Windows installer smoke test pass.

# Titan LLM Studio 12.0.0 — published desktop release

## Release status

- **Published:** December 26, 2026
- **GitHub Release:** https://github.com/perkovickarlo27-cyber/Titan-LLM-Studio/releases/tag/v12.0.0
- **Production website:** https://titan-llm-studio.pages.dev/
- **Cloudflare Pages deployment:** c3731230-e24b-4f67-b2c2-c39dc3708558 — production deploy succeeded.
- **Release workflow:** https://github.com/perkovickarlo27-cyber/Titan-LLM-Studio/actions/runs/51845998818 — completed successfully.

GitHub Release v12.0.0 contains 18 assets: nine installers and nine SHA-256 sidecars. The website manifest is version 12.0.0 and contains seven primary OS/CPU download targets plus the two Linux DEB alternatives. Every listed installer has a published asset URL and a 64-character SHA-256 value.

## Verified CI results

- Source regression suite: 178 tests passed.
- Native embedded inference backend compile and Rust tests: passed.
- Windows x86, x64 and ARM64 installer builds: passed.
- Linux x64 and ARM64 installer builds: passed.
- macOS Intel x64 and Apple Silicon ARM64 installer builds: passed.
- Both macOS DMG verification steps: passed.
- Aggregated diagnostics: passed.
- Installer filenames, all nine package checksums and release publication: passed.
- Website manifest synchronization: passed.
- Cloudflare Pages production deployment: passed.

## Published platform packages

| Platform | Published installer |
|---|---|
| Windows x86 | NSIS EXE |
| Windows x64 | NSIS EXE |
| Windows ARM64 | NSIS EXE |
| Linux x64 | AppImage and DEB |
| Linux ARM64 | AppImage and DEB |
| macOS Intel x64 | DMG |
| macOS Apple Silicon ARM64 | DMG |

## Runtime backend matrix

| Platform | Runtime support |
|---|---|
| Windows x86 | CPU |
| Windows x64 | CPU fallback + Vulkan |
| Windows ARM64 | CPU |
| Linux x64 | CPU fallback + Vulkan |
| Linux ARM64 | CPU |
| macOS Intel x64 | CPU fallback + Metal |
| macOS Apple Silicon ARM64 | CPU fallback + Metal |

Titan selects a GPU backend only when a compatible usable device is available. CPU fallback remains available where configured.

## Features included

- Local GGUF model library and Hugging Face model discovery.
- Embedded in-process llama.cpp inference; no separate llama-server is required.
- Hardware inventory and supported CPU/Vulkan/Metal runtime selection.
- Project browsing, scoped file tools, side-by-side file review and hash-bound approvals.
- Integrity-checked backup and restore.
- Local benchmarks and permission-scoped Browser Use.
- MCP server configuration and tool status.

## Known distribution limits

- Windows Authenticode signing is not configured.
- Apple code signing and notarization are not configured; macOS Gatekeeper warnings may appear.
- Minimum CPU, RAM, VRAM and storage requirements remain unpublished until representative hardware testing supports exact values.
- Browser Use is DOM-based; native desktop mouse/keyboard control and screenshot-based image vision are not included.
- Titan does not provide arbitrary shell access.
