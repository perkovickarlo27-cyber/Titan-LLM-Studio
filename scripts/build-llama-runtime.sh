#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SRC="${LLAMA_CPP_SOURCE:-$ROOT/.build/llama.cpp}"
BUILD="${LLAMA_CPP_BUILD:-$ROOT/.build/llama-build}"
OUT="$ROOT/native-app/src-tauri/resources"
REF="${LLAMA_CPP_REF:-v1.2.0}"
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
case "${TITAN_BACKEND:-cpu}" in
  vulkan) ARGS+=(-DGGML_VULKAN=ON) ;;
  cuda) ARGS+=(-DGGML_CUDA=ON) ;;
  rocm) ARGS+=(-DGGML_HIP=ON) ;;
  cpu) ARGS+=(-DGGML_VULKAN=OFF -DGGML_CUDA=OFF -DGGML_HIP=OFF) ;;
  *) echo "Unsupported TITAN_BACKEND=${TITAN_BACKEND}" >&2; exit 2 ;;
esac
cmake "${ARGS[@]}"
cmake --build "$BUILD" --config Release --target llama-server --parallel "${CMAKE_BUILD_PARALLEL_LEVEL:-2}"
BIN="$BUILD/bin/llama-server"
[ -x "$BIN" ] || BIN="$BUILD/bin/Release/llama-server"
[ -x "$BIN" ] || { echo "llama-server output not found" >&2; exit 3; }
install -m 755 "$BIN" "$OUT/llama-server"
install -m 644 "$SRC/LICENSE" "$OUT/llama.cpp-LICENSE.txt"
"$OUT/llama-server" --version
if command -v ldd >/dev/null 2>&1; then
  if ldd "$OUT/llama-server" 2>&1 | grep -q "not found"; then echo "llama-server has unresolved shared-library dependencies." >&2; exit 4; fi
fi
if command -v sha256sum >/dev/null 2>&1; then sha256sum "$OUT/llama-server" | tee "$OUT/llama-server.sha256"; else shasum -a 256 "$OUT/llama-server" | tee "$OUT/llama-server.sha256"; fi
echo "Bundled llama.cpp server: $OUT/llama-server"
