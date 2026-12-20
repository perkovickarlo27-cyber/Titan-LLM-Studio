# Titan LLM Studio 3.0.0-alpha.5 — desktop build status

## Included in this source snapshot

- Static download website with conservative OS + CPU architecture detection, manual fallback and checksum-gated installer links.
- User-provided black brain-to-processor mark used in the website, favicon, social preview, app frontend and native platform icons.
- Black intro sequence: “Titan LLM Studio” wordmark followed by the white icon tile, with reduced-motion support.
- More readable site typography and responsive layouts.
- Desktop build jobs configured for Windows x86 / x64 / ARM64, Linux x64 / ARM64 and macOS Intel / Apple Silicon.
- Native Windows `.ico`, macOS `.icns` and Linux PNG icon resources. The Tauri `productName` is `Titan LLM Studio`.
- Deployment-time GitHub / Releases / Changelog links, canonical URL, Open Graph metadata, `sitemap.xml` and `robots.txt` generation.
- No invented minimum CPU, RAM or storage requirements.

## What is not in this ZIP

No compiled EXE, AppImage, DEB or DMG is included. This environment does not provide Windows MSVC, Apple SDKs, Rust/Cargo and all native Tauri system dependencies for the target platforms. The archive is source code and automation, not an installer.

The release workflow must be run on GitHub. Push this source to the intended repository and create tag `v3.0.0-alpha.5`. The seven platform/architecture jobs build native packages, run target-specific checks, create SHA-256 sidecars and publish assets. Only after the final release-manifest sync passes will the site show active download buttons.

## Desktop targets configured in CI

| Platform | CPU target | Package | Current source status |
|---|---|---|---|
| Windows | x86 32-bit | NSIS `.exe` | CI configured; not yet built/published |
| Windows | x64 | NSIS `.exe` | CI configured; not yet built/published |
| Windows | ARM64 | NSIS `.exe` | CI configured; not yet built/published |
| Linux | x64 | `.AppImage` + `.deb` | CI configured; not yet built/published |
| Linux | ARM64 | `.AppImage` + `.deb` | CI configured; not yet built/published |
| macOS | Intel x64 | `.dmg` | CI configured; not yet built/published |
| macOS | Apple Silicon ARM64 | `.dmg` | CI configured; not yet built/published |
| Linux | x86 / ARMHF 32-bit | — | Detected; no build job |
| Android / iOS | mobile | APK / IPA | Not part of this desktop release |

macOS jobs use separate Intel and Apple Silicon runners and build DMGs. The current workflow does not configure Apple code signing or notarization, so a downloaded app may still trigger macOS Gatekeeper warnings. This needs to be resolved before a polished public macOS release.

## Windows 32-bit x86

- Dedicated `i686-pc-windows-msvc` Tauri build.
- Separate CMake `Win32` llama.cpp CPU runtime.
- The workflow checks the PE machine value `0x014C` on the application and the runtime before packaging.
- Smaller GGUF models are recommended due to the tighter address-space limit of 32-bit processes.

## Icon and desktop label

- Windows `.ico` is supplied to the Tauri bundle and installer. `productName` is `Titan LLM Studio`; that product name is used for installed app and shortcut naming.
- macOS `.icns` is supplied to the app bundle and DMG.
- Linux PNG sizes are included for desktop environments.

## Hardware requirements

Minimum CPU model, RAM and storage requirements remain unpublished. They must be determined by testing actual packages and representative GGUF models on the lowest supported hardware. Memory use varies with quantization, model size and context length.

## Website publishing

`site/prepare-site.mjs` reads `GITHUB_REPOSITORY` and `SITE_URL`; it generates `site-config.json`, canonical URL, Open Graph URL/image, sitemap and robots file. No production domain or repository was available in this source snapshot, so those settings remain unconfigured. The website can be deployed when the intended repository/host and final HTTPS domain are set.

## Verification limits

The local source checks verify JavaScript syntax, platform matching, manifest safety, website links, SEO generation, icon files and the release workflow. They do not prove that native Windows/Linux/macOS binaries compile or run. Each published installer must be smoke-tested on a matching physical or virtual OS/CPU system.
