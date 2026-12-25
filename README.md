# Titan LLM Studio 11.0.0

**Stable desktop release · December 25, 2026**

Titan LLM Studio is a native desktop workspace for managing local GGUF models, running private on-device inference and using permission-scoped tools with local projects. The website detects the likely operating system and CPU architecture and recommends the matching published installer.

- **Download:** [GitHub Release v11.0.0](https://github.com/perkovickarlo27-cyber/Titan-LLM-Studio/releases/tag/v11.0.0)
- **Website:** https://titan-llm-studio.pages.dev/
- **Changelog:** [CHANGELOG.md](CHANGELOG.md)

## Published downloads

All seven desktop targets have published installers. Linux also provides a DEB alternative alongside its AppImage.

| Platform | Published package | Approximate size |
|---|---|---:|
| Windows x86 (32-bit) | [EXE installer](https://github.com/perkovickarlo27-cyber/Titan-LLM-Studio/releases/download/v11.0.0/Titan.LLM.Studio_11.0.0_x86-setup.exe) | 5.0 MB |
| Windows x64 | [EXE installer](https://github.com/perkovickarlo27-cyber/Titan-LLM-Studio/releases/download/v11.0.0/Titan.LLM.Studio_11.0.0_x64-setup.exe) | 11.8 MB |
| Windows ARM64 | [EXE installer](https://github.com/perkovickarlo27-cyber/Titan-LLM-Studio/releases/download/v11.0.0/Titan.LLM.Studio_11.0.0_arm64-setup.exe) | 5.1 MB |
| Linux x64 | [AppImage](https://github.com/perkovickarlo27-cyber/Titan-LLM-Studio/releases/download/v11.0.0/Titan.LLM.Studio_11.0.0_amd64.AppImage) · [DEB](https://github.com/perkovickarlo27-cyber/Titan-LLM-Studio/releases/download/v11.0.0/Titan.LLM.Studio_11.0.0_amd64.deb) | 91.8 / 20.3 MB |
| Linux ARM64 | [AppImage](https://github.com/perkovickarlo27-cyber/Titan-LLM-Studio/releases/download/v11.0.0/Titan.LLM.Studio_11.0.0_aarch64.AppImage) · [DEB](https://github.com/perkovickarlo27-cyber/Titan-LLM-Studio/releases/download/v11.0.0/Titan.LLM.Studio_11.0.0_arm64.deb) | 81.9 / 9.6 MB |
| macOS Intel x64 | [DMG installer](https://github.com/perkovickarlo27-cyber/Titan-LLM-Studio/releases/download/v11.0.0/Titan.LLM.Studio_11.0.0_x64.dmg) | 9.5 MB |
| macOS Apple Silicon ARM64 | [DMG installer](https://github.com/perkovickarlo27-cyber/Titan-LLM-Studio/releases/download/v11.0.0/Titan.LLM.Studio_11.0.0_aarch64.dmg) | 9.1 MB |

The [release manifest](site/release-manifest.json) records the exact asset name, URL, displayed size and SHA-256 checksum for every platform. Each release asset has a matching `.sha256` sidecar. The website only enables downloads whose manifest entry is published and whose URL and checksum format pass validation. It does not hash the downloaded installer inside the browser; compare a locally calculated SHA-256 with the sidecar when verifying a file.

Unsupported targets — including Linux x86/ARMHF, Android and iOS — are not offered a different architecture's installer.

## Embedded inference runtime

Titan 11.0.0 uses an **in-process llama.cpp runtime**. A separate `llama-server` process is not required for local inference. GGUF models are managed in Titan's local library.

| Platform | Runtime backend |
|---|---|
| Windows x64 | CPU fallback + Vulkan |
| Linux x64 | CPU fallback + Vulkan |
| macOS Intel x64 | CPU fallback + Metal |
| macOS Apple Silicon ARM64 | CPU fallback + Metal |
| Windows x86, Windows ARM64, Linux ARM64 | CPU |

Titan checks whether the bundled runtime can use a matching device when a model loads. In Auto mode it can retry with CPU inference when GPU allocation fails. Detecting a graphics adapter does not by itself prove that inference is running on the GPU. Driver support, available memory, model architecture and context length affect real-world use.

No minimum CPU, RAM, VRAM or storage requirement is published without representative hardware measurements. Model memory use depends on quantization, context length, KV cache and runtime overhead.

## Desktop capabilities

- Local GGUF model library, model metadata and public Hugging Face model discovery.
- Managed embedded inference, hardware inventory and CPU/Vulkan/Metal backend selection where supported.
- Local conversations, project browsing and file tools.
- Side-by-side project-file change review. Applying a proposed change is tied to its SHA-256, checks that the original file has not changed and keeps a backup.
- Project backup history and integrity-checked restore.
- Local benchmarks with warm-up, time-to-first-token and prompt/generation throughput measurements.
- A local-first agent tool loop with explicit approval for project tasks.
- Browser Use through a dedicated Chromium/Chrome/Edge profile, separate from the user's normal browser profile.

### Computer-use and safety limits

Browser Use is DOM-based. It can observe pages and perform bounded navigation and interaction through a local loopback DevTools connection. It does not use a cloud browser and does not reuse the normal browser's cookies or extensions. Domain allowlists, sensitive-page and sensitive-field blocks, consent and approval gates constrain its actions.

Titan does **not** provide general-purpose terminal access or arbitrary shell commands. The fixed Node/Cargo project tasks require explicit approval and execute project code under the current OS account; they are not an operating-system sandbox.

Native Windows mouse/keyboard/window control and screenshot-based image vision are not provided by this release. Titan does not claim to understand screenshots.

## Build and verification

The v11.0.0 release workflow built and uploaded all seven platform installers, created SHA-256 sidecars, and published only after every platform and native check passed.

The source quality job runs:

```bash
npm test
npm run check
```

The release workflow also builds the desktop frontend, compiles and tests the embedded native backend, validates the Windows x64 Vulkan/MSVC and nested CMake toolchain, checks runner architectures and verifies each installer before publication.

## Website

Production website: https://titan-llm-studio.pages.dev/

The static site is hosted on **Cloudflare Pages**. For a Git-connected Pages project, use:

- Root directory: `/`
- Build command: `node site/prepare-site.mjs`
- Build output directory: `site`
- Environment variables: `GITHUB_REPOSITORY=perkovickarlo27-cyber/Titan-LLM-Studio` and `SITE_URL=https://titan-llm-studio.pages.dev`
- Production branch: `main`

The current production project can also be updated with Cloudflare Pages Direct Upload. Keep the asset paths under `site/` intact so the HTML, CSS, scripts, images, release manifest, headers, robots file and sitemap deploy together.

## Signing and distribution

The current release workflow does not configure Windows Authenticode signing or Apple code signing/notarization. macOS Gatekeeper warnings may therefore appear. Do not treat the packages as signed or notarized.

## License and model terms

Review each Hugging Face model card and its licence before downloading or using a model. Titan does not bypass gated or private repository restrictions. The embedded llama.cpp runtime includes its upstream licence in the application resources.
