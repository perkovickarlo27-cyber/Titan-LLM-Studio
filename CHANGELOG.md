# Changelog

## 3.0.0-alpha.9 — Desktop startup recovery

- Fixed a fatal startup crash caused by an event listener being attached to the removed Settings theme control. The top-bar theme toggle remains the single active theme control.
- Updated the desktop package, Tauri bundle and Rust crate versions to 3.0.0-alpha.9 so the repaired app ships as a clearly identifiable release.


## Unreleased — 3.0.0-alpha.8 candidate

These changes are in the current source implementation branch. They are not part of the already-published alpha.7 installer until merged and shipped in a later release.

- Added side-by-side current/proposed project file review. Native apply is bound to the exact proposed SHA-256, rechecks the original file hash, rejects stale approvals and retains backups.
- Removed the legacy direct text-write command so create/edit operations cannot bypass the native review flow.
- Added project backup listing and integrity-checked restore with a fresh backup of the current file before restore.
- Added a safe Markdown subset for chat rendering: escaped raw HTML, HTTP(S)-only links, fenced code, headings, lists, blockquotes and tables.
- Added local benchmark warm-up, streamed time-to-first-token capture, separate prompt/generation throughput, median and p95 latency.
- Added VRAM-aware full-GPU preflight and explicit CPU fallback when GPU compatibility or memory budget is unavailable. The estimate is heuristic, not a live free-VRAM reading; partial-layer offload is not yet calculated.
- Added a fixed project task allowlist (Node tests, Cargo check, Cargo library tests) behind explicit approval. It executes project code under the current OS user and is not an OS sandbox or general-purpose shell.
- Hardened direct GGUF import validation, project text-file writes, safe dot-config discovery, local memory recovery and full-message conversation persistence.
- Tightened website installer URL allowlisting, made release-manifest sync check version and checksum consistency, corrected Apple Silicon ARM64 availability and stabilized sitemap `lastmod`.
- Updated website privacy disclosures, image credits and the hero label so the CSS workspace illustration is not mistaken for a captured application screenshot.

## 3.0.0-alpha.7 — 2026-12-22 (published desktop release)

Published on GitHub on December 22, 2026 at 13:02 UTC.

- Published native installers and SHA-256 sidecars for Windows x86, x64 and ARM64.
- Published Linux x64 and ARM64 AppImage and DEB packages.
- Published separate macOS Intel x64 and Apple Silicon ARM64 DMG installers.
- Updated the website platform manifest to show the actual published architectures and never substitute a different CPU package.
- Shipped the desktop local GGUF model library and local inference runtime with CPU fallback.
- Bundled Vulkan runtime variants for Windows x64 and Linux x64, and Metal runtime variants for macOS Intel and Apple Silicon; GPU use depends on a matching usable device being enumerated.
- Kept Windows x86, Windows ARM64 and Linux ARM64 on CPU runtimes.
- Minimum hardware requirements remain unpublished until representative installer and model testing supports exact values.
- Windows Authenticode signing and Apple code signing/notarization are not configured in this release.

## 3.0.0-alpha.6 — 2026-12-21 (desktop overhaul preview)

- Rebuilt the desktop experience with crisp typography, persistent light/dark themes, a local dashboard and a Titan-branded intro.
- Added a local-first agent workflow with native project tools, an editor, conversation history and cancellable generation.
- Added live token streaming from the local llama.cpp server while preserving native tool-call aggregation.
- Added public Hugging Face GGUF discovery, actual file listings, model metadata and disk-aware resumable downloads with optional LFS SHA-256 verification.
- Added local GGUF discovery for common model folders and verified GGUF import.
- Improved CPU/RAM/GPU inventory and added Vulkan/Metal runtime selection only when the bundled runtime enumerates a matching usable GPU; CPU fallback remains available.
- Added release and native-build regression tests.

## 3.0.0-alpha.5 — 2026-12-20 (preview source snapshot)

- Switched website logo placements to the supplied Titan brain-to-processor mark.
- Added the website scroll progress indicator and refined reduced-motion-aware animation.
- Added a dedicated website validation workflow.
- Added the initial native release workflow and cross-platform installer matrix.

## 3.0.0-alpha.4 — 2026-12-20 (previous preview source snapshot)

- Introduced the Titan brain-to-processor identity.
- Added Windows x86, x64 and ARM64 plus Linux x64 and ARM64 release workflow targets.
- Added separate 32-bit Windows Titan and llama.cpp builds with architecture checks.
- Added conservative CPU detection and checksum-gated download manifest handling.
