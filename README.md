# Titan LLM Studio — source candidate 3.0.0-alpha.9

Titan LLM Studio is a native desktop workspace for local GGUF models, private on-device inference and permission-scoped project tools. The static website detects the likely operating system and CPU architecture and links to the exact published package.

**Published desktop release:** [v3.0.0-alpha.8](https://github.com/perkovickarlo27-cyber/Titan-LLM-Studio/releases/tag/v3.0.0-alpha.8)  
**Website:** https://titan-llm-studio.pages.dev/

## What is published

The published GitHub Release is **v3.0.0-alpha.8** with real installer assets and SHA-256 sidecars for all seven desktop targets. The current source targets **v3.0.0-alpha.9**; its installers and manifest are not public until all seven platform builds and checksum verification complete:

| OS / architecture | Package | Published size |
|---|---|---:|
| Windows x86 | NSIS EXE | 9.2 MB |
| Windows x64 | NSIS EXE | 18.5 MB |
| Windows ARM64 | NSIS EXE | 9.1 MB |
| Linux x64 | AppImage / DEB | 104.6 MB / 30.6 MB |
| Linux ARM64 | AppImage / DEB | 88.8 MB / 15.4 MB |
| macOS Intel x64 | DMG | 25.1 MB |
| macOS Apple Silicon ARM64 | DMG | 23.7 MB |

The website's release manifest names the exact asset, URL, size and SHA-256. The browser validates that download URLs point to the canonical Titan GitHub release path and that manifest checksums have the expected format. It does not hash the downloaded installer in the browser; users can compare a locally computed SHA-256 with the published sidecar.

Linux x86 and ARMHF, Android and iOS do not have installers in this desktop release. Titan must never substitute a different architecture's package.

## Runtime and GPU support

The build workflow produces these runtime variants:

| Platform | Runtime variants |
|---|---|
| Windows x86 | CPU |
| Windows x64 | CPU fallback + Vulkan |
| Windows ARM64 | CPU |
| Linux x64 | CPU fallback + Vulkan |
| Linux ARM64 | CPU |
| macOS Intel x64 | CPU fallback + Metal |
| macOS Apple Silicon ARM64 | CPU fallback + Metal |

A detected graphics adapter is not sufficient evidence that inference is using it. Titan checks whether its bundled runtime enumerates a matching usable device and keeps CPU fallback available where configured. Actual GPU usability depends on the local driver, runtime and device.

No minimum CPU, RAM, VRAM or storage requirement is published without representative hardware measurements. Model memory depends on model size, quantization, context length, KV cache and runtime overhead.

## Repository layout

- `site/` — responsive monochrome product/download website, platform detection, release manifest and website tests.
- `native-app/` — Tauri 2 + Rust desktop backend and Vite frontend.
- `scripts/` — llama.cpp runtime build scripts and release manifest synchronization.
- `.github/workflows/` — website checks and per-platform desktop release automation.
- `tests/` — platform, release, desktop-agent, model-library and native architecture regression tests.

## Desktop capabilities and limits

The desktop application includes a local GGUF model library, Hugging Face public-model discovery, managed local inference runtime, hardware inventory, project browsing, file tools, local conversation history, Titan Memory and a local-first agent tool loop.

The current source includes side-by-side project-change review. The native backend stages the proposal, binds approval to its exact content SHA-256, checks that the original file is unchanged, and retains a backup when applying an approved update. Project backup history lists previous versions with SHA-256 and supports integrity-checked restore while first backing up the current file. The benchmark uses a warm-up, streamed TTFT and separate prompt/generation throughput measurements. GPU auto-offload uses a coarse model-size/context heuristic against reported dedicated VRAM (or shared memory when dedicated VRAM is unavailable), then falls back to CPU when the estimate or memory budget is unavailable. The heuristic is not GGUF-architecture-aware or a live free-VRAM reading and cannot guarantee allocation success; the runtime may still need CPU fallback. These newer source features are **not part of the already-published alpha.7 installer**; they require a later release.

Titan does not provide a general-purpose terminal/shell. The source candidate adds **Browser Use** as a real, consent-gated local adapter: it launches a separate Chromium/Chrome/Edge profile with no normal-browser cookies or extensions, and uses the browser's loopback DevTools interface for DOM observation, navigation, clicks, safe field entry, scroll, history, tab management and download listing. It never relies on a cloud browser or a screenshot model.

Browser Use is bounded to 40 native actions per session and 24 agent actions per task, blocks repeated actions, only accepts HTTP/HTTPS URLs, supports an editable domain allowlist, withholds login/payment/security pages and sensitive fields, and requests fresh confirmation for high-impact actions. Downloads are placed in a dedicated Titan folder and are never executed by Titan. The visible Computer Use workspace includes consent scopes, session controls, stop, observation text, an action timeline and download status.

**Desktop Use is not implemented in this candidate.** No native Windows mouse/keyboard/window-control adapter is shipped yet. **Vision is also unavailable** because the current local inference interface does not expose a verified image-input contract; Titan does not pretend that it can analyze screenshots. Browser Use is DOM-based and does not require vision. A supported browser must be installed on the device.

The three fixed project tasks (Node tests, Cargo check and Cargo library tests) still require explicit approval. They execute project code under the user's OS account; they are not an OS sandbox and do not accept arbitrary shell commands. The new Alpha.9 source and Computer Use Browser adapter are not part of the already-published Alpha.8 installer until the Alpha.9 release pipeline and checksum verification finish.

## Runtime build matrix

- Windows x86 / x64 / ARM64 are built on matching or explicitly verified Windows runners.
- Linux x64 and ARM64 build AppImage and DEB packages.
- macOS Intel and Apple Silicon use distinct runners and build separate DMGs.
- Windows x64 and Linux x64 build CPU and Vulkan llama.cpp server variants.
- macOS Intel and Apple Silicon build CPU and Metal variants.
- Windows x86, Windows ARM64 and Linux ARM64 build CPU runtimes.

The release workflow checks target architectures and runtime binaries, creates SHA-256 sidecars and publishes only after required platform jobs succeed. This is a build/publish check, not a substitute for end-user smoke testing every installer.

## Website deployment

Production website: https://titan-llm-studio.pages.dev/

For Cloudflare Pages from the full source repository:
- Build command: `node site/prepare-site.mjs`
- Output directory: `site`
- Set `GITHUB_REPOSITORY` and `SITE_URL` in the build environment.

For a custom production domain, set `SITE_URL` to the final HTTPS URL. The preparation script generates canonical metadata, Open Graph URLs, sitemap, robots and repository links. The site can also be hosted on GitHub Pages or Netlify using the included workflow/configuration. The site loads three transparent product PNGs from Wikimedia Commons and DM Sans, DM Mono and Instrument Serif through Google Fonts. Those third-party requests are disclosed on the site; no analytics or chat/project data are sent to those services.

## Checks

Run the repository Node checks:

```bash
npm test
npm run check
```

The desktop release workflow also builds the production frontend, runs Linux `cargo check` and Rust unit tests, and has per-platform packaging jobs. A successful compile does not mean the installer has been installed and smoke-tested on every physical OS/CPU configuration.

## Signing and distribution

The current workflow does not provide Windows Authenticode signing or Apple code signing/notarization. macOS Gatekeeper warnings may therefore appear. Do not claim signed or notarized packages until those signatures are actually attached and verified.

## License and model terms

Review each model's Hugging Face model card and license before downloading or using it. Titan does not bypass gated/private repository restrictions. The llama.cpp runtime includes its upstream license in the application resources.
