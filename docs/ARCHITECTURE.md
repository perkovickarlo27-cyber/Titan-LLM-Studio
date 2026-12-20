# Titan LLM Studio architecture

```text
Browser
  └─ Static download portal
       ├─ OS / architecture hint (best effort)
       └─ Release manifest → GitHub release asset + SHA-256

Installed Titan LLM Studio (Tauri 2)
  ├─ Vite frontend
  │   ├─ Chat + native tool loop
  │   ├─ Model Library (local GGUF)
  │   ├─ Project browser
  │   └─ Memory / settings
  └─ Rust native layer
      ├─ system profile
      ├─ selected-folder filesystem boundary
      ├─ backup and guarded writes
      ├─ GGUF streamed import
      └─ local llama.cpp process
           └─ 127.0.0.1:<ephemeral-port> + random API token
```

## Why this split

Browser sandboxes cannot reliably enumerate all local files, read detailed hardware telemetry or launch arbitrary native executables. The website therefore only detects public platform/architecture hints and offers exact installer links. The native app handles system information, local inference and project permissions.

## Agent tool loop

1. The user opens a project folder.
2. The app scans the project tree and reads bounded likely entry files for review/build requests.
3. The model receives explicit OpenAI-compatible tool schemas.
4. Tool arguments are validated by Rust path guards; writes require explicit UI confirmation.
5. The model receives tool results and can continue with another tool call.
6. A final assistant response is shown only after tool results have been received.

The agent does not receive a general shell execution tool. This keeps the native permission boundary understandable.

## Runtime lifecycle

- `llama-server` is spawned as a child process, bound to loopback only.
- A locally generated API token is passed to the runtime and attached to app requests.
- A free ephemeral TCP port is chosen for each process so multiple local servers do not collide with a hard-coded port.
- The process is killed when the user unloads the model or the app state is dropped.
- Warm-start is opt-in by default on sufficiently provisioned desktop systems; the model is not bundled and does not consume memory until selected.

## Platform boundaries

- Windows: native x86 (32-bit), x64 and ARM64 desktop builds.
- Linux: x64 and ARM64 desktop builds. Linux 32-bit x86 and ARMHF are detected but not packaged.
- macOS: separate Intel x64 and Apple Silicon ARM64 DMG builds.
- Android and iOS are separate mobile work; they are not desktop release targets. Their inference packaging needs platform-specific runtime integration and physical-device validation.

## Desktop build packaging

Windows bundles include a matching `llama-server.exe` and verify PE architecture for x86/x64/ARM64. Linux and macOS include a matching native CPU `llama-server` binary plus its upstream license. Linux packages are built on Ubuntu 22.04; macOS uses separate Intel and Apple Silicon runners. OpenMP is disabled in the first CPU release to avoid unverified extra runtime DLLs/shared objects.

macOS signing and notarization are not configured in this preview workflow. The source pipeline's existence does not prove an installer has compiled; matching platform build and smoke tests must pass before release.
