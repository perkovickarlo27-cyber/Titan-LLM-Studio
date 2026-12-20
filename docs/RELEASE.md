# Desktop release checklist — Titan LLM Studio alpha.5

1. Confirm the release tag is exactly `v3.0.0-alpha.5` and matches `native-app/package.json`, Cargo and `tauri.conf.json`. Review the pinned llama.cpp tag `v1.2.0` and upstream security notes.
2. Run `npm test` and `npm run check`.
3. Confirm repository eligibility for Windows, Linux and macOS runners. ARM64 runner availability depends on GitHub plan and repository visibility.
4. Push the source to GitHub and create/push tag `v3.0.0-alpha.5`.
5. Verify Windows x86, Windows x64 and Windows ARM64 jobs produce matching NSIS EXE installers and SHA-256 sidecars. For x86, verify both Titan and llama-server PE machine types are `0x014C`.
6. Verify Linux x64 and ARM64 jobs each produce a matching AppImage and DEB, with checksums and no unresolved runtime libraries.
7. Verify macOS Intel and Apple Silicon jobs each build their own llama-server binary, generate a DMG, pass `hdiutil verify` and create a SHA-256 sidecar.
8. Smoke-test each installer on matching OS/CPU hardware or VMs. Test app launch, model import, CPU inference, project browsing and guarded file actions.
9. Configure Apple Developer signing/notarization before claiming the macOS packages are ready for a smooth public installation experience.
10. Confirm the GitHub Release contains all seven primary architecture-specific package assets plus Linux DEB alternatives and every checksum sidecar.
11. Confirm release-manifest sync updates the exact URLs and hashes; the website must not enable any unpublished or mismatched target.
12. Configure the repository variable `SITE_URL` to the final public HTTPS URL and verify canonical metadata, sitemap, robots, social preview and repository links on the deployed site.

Do not claim code signing unless Authenticode / Apple signing is configured. Do not claim GPU acceleration; this source snapshot configures a CPU-only runtime. Do not call an installer built until the matching CI job finishes and its binary is verified.
