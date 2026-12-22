# Titan LLM Studio 3.0.0-alpha.7 — native desktop and local inference workspace

Titan LLM Studio is a native desktop workspace with an original, calm editorial identity and a static installer website. The website detects browser platform hints and presents only release packages whose URLs and SHA-256 checksums are verified. The desktop app uses **Titan Core**, a Rust supervisor that owns local model storage, hardware inventory, process lifecycle, health checks, local authentication, logs, streaming and cancellation.

Titan Core launches a packaged native inference worker built from upstream llama.cpp. Titan owns and operates the supervisor and application integration; the upstream worker provides the transformer inference kernels. The application does not require a separately installed model-manager server.

## Repository layout

- `site/` — Titan's original marketing and download website, with persistent light/dark themes, responsive platform detection and checksum-gated installers.
- `native-app/frontend/` — desktop workspace: Home, Agent Chat, Model Library, Projects & Files, AI Tools, Titan Memory, Benchmarks and Settings.
- `native-app/src-tauri/` — Tauri 2 host and Rust Titan Core supervisor.
- `scripts/build-llama-runtime.ps1` and `scripts/build-llama-runtime.sh` — target-native inference worker build and dependency verification.
- `.github/workflows/release.yml` — source tests, Linux native compile check and per-platform release builds.
- `docs/ARCHITECTURE.md` — runtime boundaries and local-first security model.

## Titan Core runtime

- Models are stored and loaded from Titan's own local library as GGUF files.
- The inference worker listens on a random loopback-only port and receives a per-session API token.
- Stdout and stderr are redirected to an application log; the desktop UI can show the most recent 64 KB.
- Generation can be cancelled from the desktop UI.
- Windows child processes are started with the no-console flag.
- Windows x64 Vulkan dependencies are checked before launch. If either OpenSSL DLL is missing, Titan skips the GPU worker and starts the CPU worker without showing the Windows loader error dialog.
- GPU acceleration is reported only after the packaged runtime enumerates a compatible device. A detected GPU alone is not proof of inference support.

## Local model discovery

Titan lists models in its own library, scans the public Hugging Face cache and searches only folders that the user explicitly selects. GGUF headers are checked before an import is offered. Titan does not probe unrelated local inference servers or silently scan the whole disk.

## Desktop release targets

| Platform | Architecture | Package |
|---|---|---|
| Windows | x86 / x64 / ARM64 | NSIS EXE |
| Linux | x64 / ARM64 | AppImage and DEB |
| macOS | Intel x64 / Apple Silicon ARM64 | DMG |

The published alpha.7 installers were built before the current Titan Core hardening branch. This branch changes source only; it does not replace published installers. A new tagged release must be built and verified before these changes reach installed desktop packages.

macOS signing and notarization are not yet configured in the public release workflow. Minimum hardware requirements are intentionally not invented; they need representative testing with actual models and quantizations.

## Website

Production website: https://titan-llm-studio.pages.dev/

The website is static and has its own responsive Titan design. It does not read desktop hardware, upload prompts or model files, or run inference. Release downloads stay disabled unless the manifest contains an HTTPS asset URL and a valid SHA-256 checksum.

## Verification

Run the source suite with:

```bash
npm test
npm run check
```

The GitHub Actions native-check builds the production Vite frontend, runs `cargo check` for the Tauri backend on Linux and runs the native Rust unit tests. Platform installers still need to be built on their matching GitHub runners and smoke-tested on each target OS and architecture.
