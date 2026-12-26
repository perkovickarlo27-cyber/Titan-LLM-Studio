# Changelog

## 12.0.1 — installer and desktop recovery (release candidate)

- Keep the desktop workspace available when an individual startup service fails; report service status instead of replacing the app with a fatal startup screen.
- Add local service diagnostics and a privacy-safe copyable report; copied reports omit chat history, local paths, model names and MCP secrets.
- Improve failed model-library feedback with an in-place retry action.
- Embed the small WebView2 bootstrapper in Windows installers and add a Windows x64 install/uninstall smoke-test to the release pipeline.
- Refine the monochrome Runtime & Device diagnostics surfaces and error states.


## 12.0.0 — 2026-12-26 (desktop release)

- Refined the desktop and download website into a consistent responsive monochrome interface, including improved spacing, sizing and motion.
- Expanded bounded GGUF discovery across Downloads, Documents, Desktop, OneDrive and common model folders and local caches.
- Improved MCP server status/configuration integration and local tool visibility.
- Improved the website presentation and kept platform recommendations tied to the actual OS and CPU architecture.
- Rebuilt the desktop release pipeline around native checks, independent platform builds, per-platform diagnostics, package verification and SHA-256 sidecars.
- Preserved the embedded llama.cpp runtime, CPU fallback and supported Vulkan/Metal builds.

## 11.0.0 — 2026-12-25 (stable desktop release)

- Published verified native desktop installers for Windows x86, x64 and ARM64; Linux x64 and ARM64; and macOS Intel x64 and Apple Silicon ARM64.
- Published Linux AppImage and DEB packages, separate macOS DMG installers, and SHA-256 sidecar files for every released installer.
- Replaced the standalone llama-server dependency with an in-process embedded llama.cpp runtime for local GGUF inference.
- Built Vulkan runtime variants for Windows x64 and Linux x64, Metal variants for macOS Intel and Apple Silicon, and CPU runtimes for the remaining targets. Auto mode retains CPU fallback when GPU allocation fails.
- Shipped the local GGUF model library, public Hugging Face model discovery, hardware inventory, local conversation history, project tools and the local-first agent workflow.
- Shipped hash-bound side-by-side project-file review, integrity-checked backup and restore, and local benchmark measurements for warm-up, time-to-first-token and prompt/generation throughput.
- Shipped the consent-gated Browser Use adapter with a separate browser profile, DOM-based navigation and interaction, domain allowlisting, sensitive-page restrictions, action limits and approval gates.
- Kept general-purpose shell access, native desktop mouse/keyboard control, screenshot vision, Windows Authenticode signing and Apple signing/notarization out of this release.
- Reworked the release pipeline to verify seven platform builds, native runtime checks, package architecture, filenames and SHA-256 checksums before replacing the v11.0.0 GitHub release and synchronizing the website manifest.

## 3.0.0-alpha.9 — Startup recovery and Browser Use source candidate

- Fixed the stale Settings theme event-listener binding that caused a fatal null `addEventListener` startup error.
- Added an isolated local Chromium / Chrome / Edge Browser Use adapter. It launches a dedicated profile without the user's normal cookies or extensions and connects only to a loopback DevTools endpoint.
- Added DOM-first page observation, navigation, visible interactive controls, safe text/search/url entry, scroll, history, tab open/list/switch/close and a dedicated browser-download folder.
- Added consent-gated Browser Use, a configurable allowed-domain list, HTTP/HTTPS-only navigation, sensitive-page/field blocking, approval for high-impact clicks, a 40-action native session limit, duplicate-action detection and pause/resume/stop.
- Added a Computer Use workspace with session controls, observed page details, action timeline and download status. Revoking master or Browser scope consent stops the active browser session.
- Desktop Use (native mouse/keyboard/window control) and image vision were explicitly not implemented. The local inference contract did not expose a verified image-input path, so Titan did not claim screenshot understanding.
- Updated the quality gate to syntax-check the Browser Use safety module and enabled the release pipeline for the source candidate.

## 3.0.0-alpha.9 — Desktop startup recovery

- Fixed a fatal startup crash caused by an event listener being attached to the removed Settings theme control. The top-bar theme toggle remains the single active theme control.
- Updated the desktop package, Tauri bundle and Rust crate versions to 3.0.0-alpha.9 so the repaired app ships as a clearly identifiable release.

## 3.0.0-alpha.8 — Published source changes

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

- Published native installers and SHA-256 sidecars for Windows x86, x64 and ARM64.
- Published Linux x64 and ARM64 AppImage and DEB packages.
- Published separate macOS Intel x64 and Apple Silicon ARM64 DMG installers.
- Updated the website platform manifest to show the actual published architectures and never substitute a different CPU package.
- Shipped the desktop local GGUF model library and local inference runtime with CPU fallback.
- Bundled Vulkan runtime variants for Windows x64 and Linux x64, and Metal runtime variants for macOS Intel and Apple Silicon; GPU use depends on a matching usable device being enumerated.
- Kept Windows x86, Windows ARM64 and Linux ARM64 on CPU runtimes.
- Minimum hardware requirements remain unpublished until representative installer and model testing supports exact values.
- Windows Authenticode signing and Apple code signing/notarization were not configured in this release.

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
