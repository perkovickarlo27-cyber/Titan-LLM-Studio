# Changelog

## 3.0.0-alpha.5 — 2026-12-20 (preview source snapshot; not yet published)

- Switched all website logo placements to a self-contained copy of the official Titan brain-to-processor app icon, fixing the black-on-black transparent mark in the header and footer.
- Added an accessible scroll progress indicator and refined hero ambience, orbit, hover and FAQ animations with reduced-motion support.
- Added a dedicated website-only validation workflow so site changes do not restart desktop installer builds.
- Removed four obsolete Cloudflare Pages deployment snapshots, keeping the single current production deployment.


- Applied the user-provided black brain-to-processor mark across the website, native app, favicon, social preview and desktop platform icons.
- Added a short black-screen brand intro: Titan LLM Studio wordmark, then the icon; respects reduced-motion preferences and only plays once per tab session.
- Improved website body type sizes, text contrast, hero hierarchy, responsive typography and mobile presentation.
- Replaced the abstract hero artwork with a real CPU photograph sourced from Wikimedia Commons / Pixabay and credited CC0 1.0; no fabricated app screenshots are presented.
- Renamed the native product metadata and visible app title to Titan LLM Studio.
- Added Windows `.ico`, macOS `.icns`, Linux PNG sizes and a standalone 1024px desktop icon source.
- Extended the release matrix with macOS Intel and Apple Silicon DMG jobs.
- Kept Windows x86, x64 and ARM64 plus Linux x64 and ARM64, with target-specific CPU runtime builds.
- Added release manifest mapping and checksum requirements for both macOS DMG targets.
- Kept downloads disabled until real installers and SHA-256 sidecars are uploaded to a tagged GitHub Release.
- Kept minimum hardware requirements unpublished pending actual installer/model tests.

### Release status

This source archive contains code and CI automation, not compiled EXE, AppImage, DEB or DMG files. GitHub Actions must build the seven desktop target combinations and publish valid checksums before the website enables downloads. macOS signing and notarization are not configured yet.

## 3.0.0-alpha.4 — 2026-12-20 (previous preview source snapshot)

- Introduced the user-provided brain-to-processor Titan identity.
- Added Windows x86, x64 and ARM64 plus Linux x64 and ARM64 release workflows.
- Added separate 32-bit Windows Titan and llama.cpp builds with PE architecture checks.
- Added conservative CPU detection and checksum-gated download manifest handling.
