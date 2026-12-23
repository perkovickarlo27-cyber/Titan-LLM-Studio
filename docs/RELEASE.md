# Desktop release checklist — Titan LLM Studio

## Current published release

GitHub Release `v3.0.0-alpha.7` contains installers and SHA-256 sidecars for all seven desktop targets:

| Target | Published package |
|---|---|
| Windows x86 | NSIS EXE · 9.2 MB |
| Windows x64 | NSIS EXE · 18.4 MB |
| Windows ARM64 | NSIS EXE · 9.0 MB |
| Linux x64 | AppImage · 104.6 MB; DEB · 30.6 MB |
| Linux ARM64 | AppImage · 88.8 MB; DEB · 15.3 MB |
| macOS Intel x64 | DMG · 25.0 MB |
| macOS Apple Silicon ARM64 | DMG · 23.7 MB |

These are published artifacts, not proof that each package has been smoke-tested on every physical device. Signing and notarization are not configured.

## Runtime backend matrix

- Windows x86: CPU.
- Windows x64: CPU fallback plus Vulkan runtime.
- Windows ARM64: CPU.
- Linux x64: CPU fallback plus Vulkan runtime.
- Linux ARM64: CPU.
- macOS Intel x64: CPU fallback plus Metal runtime.
- macOS Apple Silicon ARM64: CPU fallback plus Metal runtime.

Titan must use a GPU runtime only when it enumerates a compatible usable device. A detected display adapter alone is not proof that inference is running on that GPU. CPU fallback must remain available where configured.

## Checklist for the next release

1. Confirm the application version is identical in `native-app/package.json`, Cargo and `tauri.conf.json`.
2. Push a matching `v<version>` tag only after source tests pass.
3. Run all seven platform jobs: Windows x86 / x64 / ARM64, Linux x64 / ARM64, macOS Intel / Apple Silicon.
4. Verify each application binary and bundled llama.cpp runtime has the exact target architecture.
5. Verify AppImage and DEB packages for both Linux architectures.
6. Verify each DMG with `hdiutil verify`; verify application and runtime architectures match the runner.
7. Verify every installer has a SHA-256 sidecar; compare it with the GitHub API asset digest when available.
8. Verify release tag, application version and website manifest version match exactly.
9. Confirm the manifest maps the exact OS/CPU package and never substitutes a different architecture.
10. Run `npm test`, `npm run check`, frontend build, `cargo check` and `cargo test --lib`.
11. Smoke-test packages on matching OS/CPU devices: app launch, model import, CPU inference, optional GPU enumeration/fallback, project browsing and guarded file actions.
12. Verify production download links, checksum display, canonical URL, sitemap, robots, social preview and mobile layout.

## Project change approval

The current source includes side-by-side review and hash-bound native approval. Before merging this implementation, verify:
- the UI shows the current and proposed contents before any write;
- reject and Escape discard the staged proposal;
- apply uses the exact reviewed SHA-256;
- the native backend rechecks the original file hash and active project root;
- a changed original file causes a refusal rather than an overwrite;
- approvals are one-time and backups are preserved;
- backup history verifies SHA-256, prevents path escape/symlink restore and backs up the current version before restore;
- binary files and symlink paths cannot be edited as text;
- GPU offload checks a safe VRAM/shared-memory budget and falls back to CPU when memory is insufficient or unknown;
- benchmark separates TTFT, prompt processing and generation timing.

Rename, delete and folder creation still require explicit confirmation. Do not describe every operation as a diff review if it is not.

## Signing and security

Do not claim Windows Authenticode signing or Apple code signing/notarization unless the packaged binaries carry valid signatures. The current macOS DMGs are not notarized.

## Computer Use roadmap

Computer Use is not part of published alpha.7. Planned sequence:
1. Browser Use MVP with a local isolated browser, narrow permission scopes, visible action log and working pause/stop.
2. Windows Desktop Use scoped to a user-selected window/monitor, explicit OS permissions and confirmation for risky actions.
3. macOS/Linux adapters after platform-specific tests.
4. Local vision-model support only for models that actually expose image input.

Website prompt injection must never expand permissions, access secrets or bypass confirmation. Screenshots and logs stay local and must not be retained without explicit consent.

## Release signing

Plan Windows Authenticode signing, Apple Developer signing and notarization before polished public distribution. Do not claim a signature unless it is attached and verified in the published binary.
