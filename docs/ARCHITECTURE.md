# Titan LLM Studio architecture

Titan is a native local-first workspace. The UI does not connect to a separately installed model manager or ask the user to configure a third-party inference service.

```text
Titan desktop (Tauri 2)
  ├─ Frontend workspace
  │   ├─ Chat and visible agent activity
  │   ├─ GGUF library and downloads
  │   ├─ Permission-scoped project browser
  │   ├─ Local memory and benchmarks
  │   └─ Hardware and runtime status
  └─ Titan Core (Rust supervisor)
      ├─ model storage and GGUF validation
      ├─ CPU/GPU preflight and dependency checks
      ├─ hidden child-process lifecycle
      ├─ loopback-only port and per-session token
      ├─ health checks, bounded logs and cancellation
      └─ packaged native inference worker
           └─ 127.0.0.1:<ephemeral-port>
```

## Titan Core owns the lifecycle

Titan Core selects the model from Titan's own storage, verifies the path remains inside that storage, creates a random API token and reserves a free loopback port. It starts the packaged inference worker as a child process, redirects stdout and stderr to the application log, checks its health endpoint and terminates it when the model is unloaded or the application exits.

On Windows, all helper and inference child processes use the no-console creation flag. The GPU worker is preflighted before launch. For the Windows x64 Vulkan worker, both OpenSSL DLLs are checked in the worker directory, application directory and PATH. If either dependency is missing, Titan does not execute the GPU binary: the supervisor records the reason and starts the CPU worker instead. This prevents the Windows loader from displaying a system DLL error dialog.

The worker is the packaged llama.cpp inference engine. Titan Core is the product-owned runtime supervisor around that engine; it manages model selection, process isolation, local authentication, health checks, logs, streaming events and cancellation. This is not a claim that Titan rewrote the underlying transformer inference kernels.

## Local model discovery

Titan lists GGUF files installed in its own model library, searches the public Hugging Face cache and scans only folders the user explicitly selects. It validates file headers before offering an import. It does not probe other model servers or read arbitrary folders across the disk.

## Agent tool boundary

1. The user opens a project folder.
2. Titan reads bounded source files and presents the project context to the local model.
3. The model can request permission-scoped native tools for file operations and search.
4. Rust validates every relative path against the selected project root.
5. Writes, renames, deletes and folder creation require explicit confirmation; destructive changes are backed up.
6. Chat tokens are streamed into the desktop UI and can be cancelled through a native generation ID.

There is no general shell or terminal execution command exposed to the model.

## Platform boundaries

Windows builds target x86, x64 and ARM64. Linux builds target x64 and ARM64. macOS builds target Intel x64 and Apple Silicon ARM64. GPU inference is advertised only when the matching packaged backend passes preflight and enumerates a compatible device. CPU inference remains the compatibility fallback.

The website is a static release portal. It detects the browser's platform hints and enables only the exact installer whose release asset and checksum are verified. Prompts, project contents and model weights are not sent to the website.
