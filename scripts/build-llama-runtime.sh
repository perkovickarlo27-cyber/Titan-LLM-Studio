#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SRC="${LLAMA_CPP_SOURCE:-$ROOT/.build/llama.cpp}"
BUILD_SETTING="${LLAMA_CPP_BUILD:-.build/llama-build}"
if [[ "$BUILD_SETTING" = /* ]]; then BUILD="$BUILD_SETTING"; else BUILD="$ROOT/$BUILD_SETTING"; fi
OUT="$ROOT/native-app/src-tauri/resources"
REF="${LLAMA_CPP_REF:-v1.2.0}"
BACKEND="${TITAN_BACKEND:-cpu}"
RUNTIME_FILE="${TITAN_RUNTIME_FILENAME:-llama-server}"
case "$RUNTIME_FILE" in */*|*\\*) echo "Runtime output must be a filename, not a path." >&2; exit 7 ;; esac
mkdir -p "$ROOT/.build" "$OUT"
MACHINE_ARCH="$(uname -m)"
case "$MACHINE_ARCH" in
  x86_64|amd64) MACHINE_ARCH=x64 ;;
  aarch64|arm64) MACHINE_ARCH=arm64 ;;
  armv7l|armv6l) MACHINE_ARCH=armhf ;;
  *) echo "Unsupported build runner architecture: $MACHINE_ARCH" >&2; exit 5 ;;
esac
if [ -n "${TITAN_EXPECTED_ARCH:-}" ] && [ "$MACHINE_ARCH" != "$TITAN_EXPECTED_ARCH" ]; then
  echo "Runner architecture mismatch: expected ${TITAN_EXPECTED_ARCH}, got ${MACHINE_ARCH}" >&2
  exit 6
fi
if [ ! -d "$SRC/.git" ]; then git clone --depth 1 --branch "$REF" https://github.com/ggml-org/llama.cpp.git "$SRC"; else git -C "$SRC" fetch --depth 1 origin "$REF" && git -C "$SRC" checkout --detach FETCH_HEAD; fi
ARGS=(-S "$SRC" -B "$BUILD" -DCMAKE_BUILD_TYPE=Release -DLLAMA_BUILD_SERVER=ON -DLLAMA_BUILD_TESTS=OFF -DLLAMA_BUILD_EXAMPLES=OFF -DLLAMA_CURL=OFF -DGGML_NATIVE=OFF -DGGML_OPENMP=OFF -DBUILD_SHARED_LIBS=OFF)
case "$BACKEND" in
  vulkan)
    ARGS+=(-DGGML_VULKAN=ON -DGGML_CUDA=OFF -DGGML_HIP=OFF -DGGML_METAL=OFF)
    if [ -n "${VULKAN_HEADERS_DIR:-}" ]; then
      if [ ! -f "$VULKAN_HEADERS_DIR/include/vulkan/vulkan.hpp" ]; then
        echo "Vulkan headers were not found under VULKAN_HEADERS_DIR=$VULKAN_HEADERS_DIR" >&2
        exit 10
      fi
      ARGS+=("-DVulkan_INCLUDE_DIR=$VULKAN_HEADERS_DIR/include")
    fi
    ;;
  metal) [[ "$(uname -s)" == "Darwin" ]] || { echo "Metal backend only builds on macOS." >&2; exit 8; }; ARGS+=(-DGGML_METAL=ON -DGGML_VULKAN=OFF -DGGML_CUDA=OFF -DGGML_HIP=OFF) ;;
  cuda) ARGS+=(-DGGML_CUDA=ON) ;;
  rocm) ARGS+=(-DGGML_HIP=ON) ;;
  cpu) ARGS+=(-DGGML_VULKAN=OFF -DGGML_CUDA=OFF -DGGML_HIP=OFF -DGGML_METAL=OFF) ;;
  *) echo "Unsupported TITAN_BACKEND=$BACKEND" >&2; exit 2 ;;
esac
cmake "${ARGS[@]}"
cmake --build "$BUILD" --config Release --target llama-server --parallel "${CMAKE_BUILD_PARALLEL_LEVEL:-2}"
BIN="$BUILD/bin/llama-server"
[ -x "$BIN" ] || BIN="$BUILD/bin/Release/llama-server"
[ -x "$BIN" ] || { echo "llama-server output not found" >&2; exit 3; }
install -m 755 "$BIN" "$OUT/$RUNTIME_FILE"
install -m 644 "$SRC/LICENSE" "$OUT/llama.cpp-LICENSE.txt"
"$OUT/$RUNTIME_FILE" --version
if [ "$BACKEND" = "vulkan" ]; then
  LOADER="$(ldconfig -p 2>/dev/null | awk '/libvulkan\.so\.1/{print $NF; exit}')"
  if [ -z "$LOADER" ] || [ ! -f "$LOADER" ]; then echo "Vulkan loader libvulkan.so.1 was not found." >&2; exit 9; fi
  cp -L "$LOADER" "$OUT/libvulkan.so.1"
  LD_LIBRARY_PATH="$OUT${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}" "$OUT/$RUNTIME_FILE" --version
  LD_LIBRARY_PATH="$OUT${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}" "$OUT/$RUNTIME_FILE" --list-devices
else
  "$OUT/$RUNTIME_FILE" --version
fi
if command -v ldd >/dev/null 2>&1; then
  if LD_LIBRARY_PATH="$OUT${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}" ldd "$OUT/$RUNTIME_FILE" 2>&1 | grep -q "not found"; then echo "$RUNTIME_FILE has unresolved shared-library dependencies." >&2; exit 4; fi
fi
if command -v sha256sum >/dev/null 2>&1; then sha256sum "$OUT/$RUNTIME_FILE" | tee "$OUT/$RUNTIME_FILE.sha256"; else shasum -a 256 "$OUT/$RUNTIME_FILE" | tee "$OUT/$RUNTIME_FILE.sha256"; fi
echo "Bundled llama.cpp $BACKEND server: $OUT/$RUNTIME_FILE"
