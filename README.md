# Titan LLM Studio

**Latest published desktop release: v12.0.0 · December 26, 2026**

The v12.0.1 patch candidate adds safer startup recovery, local diagnostics and a Windows installer smoke test; it will be listed as a release only after all builds pass.

Titan LLM Studio is a native desktop workspace for local GGUF models, on-device inference, project files and permission-scoped AI tools.

- **Download:** [Titan LLM Studio v12.0.0](https://github.com/perkovickarlo27-cyber/Titan-LLM-Studio/releases/tag/v12.0.0)
- **Website:** https://titan-llm-studio.pages.dev/
- **Changelog:** [CHANGELOG.md](CHANGELOG.md)

## Desktop downloads

The release pipeline builds architecture-specific installers for Windows x86, x64 and ARM64; Linux x64 and ARM64 (AppImage and DEB); and macOS Intel x64 and Apple Silicon ARM64 (DMG). The release is published only after all platform builds and native checks pass. Each installer is accompanied by a SHA-256 sidecar, and the website manifest is synchronized from the real GitHub release assets.

Unsupported targets — including Linux x86/ARMHF, Android and iOS — are not offered a different architecture's installer.

## Embedded inference runtime

Titan uses an **in-process llama.cpp runtime**. A separate `llama-server` process is not required for local inference. GGUF models are managed in Titan's local library.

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

- Local GGUF model library, model metadata and public Hugging Face model discovery, with discovery across common local model folders.
- Managed embedded inference, hardware inventory and CPU/Vulkan/Metal backend selection where supported.
- Local conversations, project browsing and file tools.
- Independent startup service checks, model-library retry feedback and a privacy-safe diagnostics report.
- Side-by-side project-file change review. Applying a proposed change is tied to its SHA-256, checks that the original file has not changed and keeps a backup.
- Project backup history and integrity-checked restore.
- Local benchmarks with warm-up, time-to-first-token and prompt/generation throughput measurements.
- Local-first agent tooling with explicit approval for project tasks.
- MCP server configuration and connection/tool status controls.
- Browser Use through a dedicated browser profile, separate from the user's normal browser profile.

### Computer-use and safety limits

Browser Use is DOM-based. It can observe pages and perform bounded navigation and interaction through a local loopback DevTools connection. It does not use a cloud browser and does not reuse the normal browser's cookies or extensions. Domain allowlists, sensitive-page and sensitive-field blocks, consent and approval gates constrain its actions.

Titan does **not** provide general-purpose terminal access or arbitrary shell commands. Fixed project tasks require explicit approval and execute under the current OS account; they are not an operating-system sandbox. Native desktop mouse/keyboard control and screenshot-based image vision are not provided by this release.

## Build and verification

The release workflow runs source regression tests, a native runtime check, seven platform builds and a Windows x64 install/uninstall smoke test. It verifies installer naming, expected architectures and SHA-256 files before publishing. The source quality checks are:

```bash
npm test
npm run check
```

## Website

Production website: https://titan-llm-studio.pages.dev/

The static site is hosted on **Cloudflare Pages**. Its release manifest maps each supported OS/CPU target to the matching published installer and verified checksum. The website only enables downloads whose manifest entries have been synchronized from the real GitHub release.

## Signing and distribution

Windows Authenticode signing and Apple code signing/notarization are not configured. macOS Gatekeeper warnings may therefore appear. Do not treat the packages as signed or notarized.

## License and model terms

Review each Hugging Face model card and its licence before downloading or using a model. Titan does not bypass gated or private repository restrictions. The embedded llama.cpp runtime includes its upstream licence in the application resources.
