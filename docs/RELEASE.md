# Desktop release checklist — Titan LLM Studio

## Target release: v12.0.1

The 12.0.1 desktop release is built from the current `main` source. It is not considered published until the GitHub release contains all installers and SHA-256 sidecars and the website manifest points to those exact assets.

## Platform matrix

| Target | Package |
|---|---|
| Windows x86 | NSIS EXE |
| Windows x64 | NSIS EXE |
| Windows ARM64 | NSIS EXE |
| Linux x64 | AppImage and DEB |
| Linux ARM64 | AppImage and DEB |
| macOS Intel x64 | DMG |
| macOS Apple Silicon ARM64 | DMG |

The CI workflow runs source regression tests, compiles and tests the embedded native runtime, builds the seven independent platform targets, collects diagnostics even when a platform fails, verifies package names and sizes, checks SHA-256 sidecars and publishes only after all required jobs pass.

## Runtime backend matrix

- Windows x86: CPU.
- Windows x64: CPU fallback plus Vulkan runtime.
- Windows ARM64: CPU.
- Linux x64: CPU fallback plus Vulkan runtime.
- Linux ARM64: CPU.
- macOS Intel x64 and Apple Silicon ARM64: CPU fallback plus Metal runtime.

A detected graphics adapter alone is not proof of active GPU inference. Titan must enumerate and successfully use a compatible device; CPU fallback remains available where configured.

## Release publication checks

1. Confirm version 12.0.1 is identical in the root package, native package, Cargo manifest and Tauri config.
2. Run source regression checks and native runtime compilation/tests.
3. Build all seven OS/CPU targets independently.
4. Verify expected executable/package architecture and installer filenames.
5. Verify Linux AppImage and DEB packages for both supported architectures.
6. Verify each macOS DMG with `hdiutil verify`.
7. Create and validate a SHA-256 sidecar for every installer.
8. Publish tag `v12.0.1` only after all platform jobs and diagnostics succeed.
9. Synchronize the download website manifest from the real release assets and compare GitHub release digests.
10. Deploy the complete `site/` directory to the existing Cloudflare Pages project `titan-llm-studio`.
11. Check the production page, platform matching, download URLs and checksum display.

## Project change approval

The current source includes side-by-side review and hash-bound native approval. Applying a proposed change is bound to the reviewed SHA-256, rechecks the original file and retains a backup. Backup restore verifies the selected backup and backs up the current file first. Rename, delete and folder creation require explicit confirmation.

## Signing and security

Windows Authenticode signing and Apple code signing/notarization are not configured. Do not claim that an installer is signed or notarized unless its actual signature has been verified.

## Computer-use limits

Browser Use is DOM-based through a dedicated local browser profile. It is not native desktop mouse/keyboard control or screenshot vision. Titan does not expose a general-purpose terminal or arbitrary shell; fixed project tasks require explicit approval and execute under the user's OS account rather than an OS sandbox.
