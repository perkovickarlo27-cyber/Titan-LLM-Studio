# Titan LLM Studio — next desktop release checklist

This checklist applies to the next tagged release after the current alpha.7 baseline. Do not publish installers from an unverified source branch.

1. Merge the Titan Core hardening branch only after the root source/platform tests, website checks, frontend production build, Rust compile and Rust unit tests all pass.
2. Bump the version consistently in `native-app/package.json`, `native-app/src-tauri/Cargo.toml`, `native-app/src-tauri/tauri.conf.json`, and release workflow defaults. Use the same new tag everywhere.
3. Confirm Windows x86, Windows x64, Windows ARM64, Linux x64, Linux ARM64, macOS Intel and macOS Apple Silicon jobs run on matching native runners.
4. On Windows x64, inspect the packaged Vulkan worker and verify that its required OpenSSL DLLs are included. Also test the negative path: remove one DLL from a local test package and verify Titan Core chooses CPU before launching the GPU worker and no system DLL dialog appears.
5. Verify all child processes are hidden, loopback-only, authenticated with a per-session token and terminated when the model is unloaded.
6. Test model import, GGUF header validation, installed model selection, warm start, GPU compatibility detection and CPU fallback.
7. Test streaming, stop generation, native project tools, file approval, backups and bounded log display.
8. Smoke-test the original Titan light/dark design at common desktop scaling levels and narrow window widths. Check that hardware, model, server and memory statuses never render raw missing values.
9. Verify website manual platform selection, exact architecture matching, theme persistence, mobile navigation and checksum-gated download links.
10. Confirm each published release asset has its expected SHA-256 sidecar and the release manifest points to the exact new tag.
11. Deploy the static website only after the release manifest is synced; then check the live download URLs and desktop preview content.
12. Keep macOS signing/notarization and hardware minimums clearly labelled as pending until they have been actually completed and measured.

The Titan Core supervisor is Titan-owned. The packaged inference worker is built from upstream llama.cpp. Do not describe the worker's inference kernels as written from scratch by Titan.
