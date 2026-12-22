# Titan LLM Studio 3.0.0-alpha.5 — Native desktop preview

Titan LLM Studio is split into a static download website and an installed native desktop application. The website detects the likely operating system and CPU architecture, then shows only the exact matching release package. The installed app handles local GGUF models, llama.cpp inference and permission-scoped project tools.

This repository contains **source and release automation**, not precompiled installers. The build workflow is configured for Windows x86 / x64 / ARM64, Linux x64 / ARM64, and macOS Intel / Apple Silicon. EXE, AppImage, DEB and DMG files are not considered available until the matching CI job succeeds, the checksum is generated and the release-manifest sync completes.

## What's included

- `site/` — responsive, light/monochrome download portal with larger readable typography, a short brand intro, conservative OS/CPU detection and checksum-gated downloads.
- `site/titan-mark.png` — transparent version of the user-provided brain-to-processor mark.
- `site/titan-app-icon.png` and `site/favicon.png` — website/app icon assets.
- `site/social-preview.png` — 1200×630 social preview using the approved Titan mark.
- `native-app/` — Tauri 2 + Rust desktop application, Vite frontend and Titan Core runtime supervisor.
- `native-app/src-tauri/icons/icon.ico` — Windows desktop and installer icon; its product/shortcut label is **Titan LLM Studio**.
- `native-app/src-tauri/icons/icon.icns` — macOS application icon; the `.app` and DMG use the same product name.
- `scripts/build-llama-runtime.ps1` — Windows x86 / x64 / ARM64 CPU runtime build with PE-header architecture verification.
- `scripts/build-llama-runtime.sh` — Linux and macOS native CPU runtime build.
- `.github/workflows/release.yml` — per-architecture desktop build, checksums and GitHub Release publication.
- `site/prepare-site.mjs` — canonical URL, Open Graph metadata, sitemap, robots and real repository links from deployment settings.

## Desktop release matrix

| OS | CPU | Package | Current state |
|---|---|---|---|
| Windows | x86 32-bit | NSIS `.exe` | CI job configured; not yet published |
| Windows | x64 | NSIS `.exe` | CI job configured; not yet published |
| Windows | ARM64 | NSIS `.exe` | CI job configured; not yet published |
| Linux | x64 | `.AppImage` + `.deb` | CI job configured; not yet published |
| Linux | ARM64 | `.AppImage` + `.deb` | CI job configured; not yet published |
| macOS | Intel x64 | `.dmg` | CI job configured; not yet published |
| macOS | Apple Silicon ARM64 | `.dmg` | CI job configured; not yet published |

Linux x86 and ARMHF are detected so the portal can explain why they are unsupported; they do not receive another architecture's installer. Android and iOS are separate mobile targets and are not part of this desktop release. GPU inference is advertised only when the packaged backend passes dependency preflight and enumerates a compatible device. Windows Vulkan startup falls back to CPU before process launch when required OpenSSL DLLs are missing.

macOS DMGs are not code-signed or notarized by this source workflow yet. Public distribution will need Apple Developer signing/notarization before the installer can offer the smoothest Gatekeeper experience.

## Website deployment

The website is static. For Cloudflare Pages from the full source repository, use build command `node site/prepare-site.mjs` and output directory `site`. Set `GITHUB_REPOSITORY` and `SITE_URL` in the build environment. Netlify uses the included root `netlify.toml`. GitHub Pages is configured by `.github/workflows/site.yml` and derives its Pages URL from `GITHUB_REPOSITORY`; set repository variable `SITE_URL` when using a custom domain.

A final production domain and repository URL have not been supplied in this source snapshot, so `site-config.json` remains unconfigured. GitHub / Releases / Changelog links and canonical metadata are populated during deployment, not guessed in advance.

## Publish real installers

1. Push the complete source to the intended GitHub repository on its default branch.
2. Confirm that the repository has the required Windows, Linux and macOS hosted runners available. ARM64 hosted-runner eligibility varies by repository plan and visibility.
3. Push tag `v3.0.0-alpha.5` (it must match `native-app/package.json`, Cargo and Tauri versions).
4. Check each of the seven platform/architecture jobs and the final publish job.
5. Verify the generated release contains the matching installers and `.sha256` sidecars. The publish job fails closed if any required primary package or checksum is absent.
6. The workflow synchronizes `site/release-manifest.json`; the website enables only assets with HTTPS URLs and valid SHA-256 values.
7. Deploy the website after configuring the final `SITE_URL` / domain.

## Local checks

```bash
npm run check
```

The local test suite checks the platform matrix, manifest safety, release workflow, architecture distinctions, brand assets, navigation and website metadata. It does **not** compile the Windows, Linux or macOS binaries. This environment has no Windows MSVC, Apple SDK or complete native Tauri build toolchain, so native installers must be built on the corresponding GitHub Actions runners and smoke-tested on the matching operating systems.

## Icon and shortcut label

The user-provided black brain-to-processor emblem has been retained as the symbol. Windows uses `icon.ico`; macOS uses `icon.icns`; Linux uses the PNG icon sizes. Tauri's `productName` is set to `Titan LLM Studio`, which is the name shown in operating-system app metadata, installers and shortcut/start-menu entries.
