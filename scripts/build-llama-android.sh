#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SRC="${LLAMA_CPP_SOURCE:-$ROOT/.build/llama.cpp}"
BUILD="$ROOT/.build/llama-android-arm64"
OUT="$ROOT/native-app/src-tauri/resources"
NDK="${ANDROID_NDK_HOME:-${ANDROID_NDK_ROOT:-}}"
REF="${LLAMA_CPP_REF:-v1.2.0}"
[ -n "$NDK" ] && [ -d "$NDK" ] || { echo 'ANDROID_NDK_HOME must point to an installed Android NDK.' >&2; exit 2; }
if [ ! -d "$SRC/.git" ]; then mkdir -p "$ROOT/.build"; git clone --depth 1 --branch "$REF" https://github.com/ggml-org/llama.cpp.git "$SRC"; else git -C "$SRC" fetch --depth 1 origin "$REF" && git -C "$SRC" checkout --detach FETCH_HEAD; fi
cmake -S "$SRC" -B "$BUILD" \
  -DCMAKE_TOOLCHAIN_FILE="$NDK/build/cmake/android.toolchain.cmake" \
  -DANDROID_ABI=arm64-v8a -DANDROID_PLATFORM=android-28 -DANDROID_STL=c++_static \
  -DCMAKE_BUILD_TYPE=Release -DLLAMA_BUILD_SERVER=ON -DLLAMA_BUILD_TESTS=OFF -DLLAMA_BUILD_EXAMPLES=OFF \
  -DLLAMA_CURL=OFF -DGGML_NATIVE=OFF -DGGML_OPENMP=OFF -DGGML_VULKAN=OFF
cmake --build "$BUILD" --config Release --target llama-server --parallel "${CMAKE_BUILD_PARALLEL_LEVEL:-2}"
BIN="$BUILD/bin/llama-server"
[ -x "$BIN" ] || { echo 'Android llama-server output not found' >&2; exit 3; }
install -m 755 "$BIN" "$OUT/llama-server"
install -m 644 "$SRC/LICENSE" "$OUT/llama.cpp-LICENSE.txt"
sha256sum "$OUT/llama-server" | tee "$OUT/llama-server-android-arm64.sha256"
echo 'Android ARM64 runtime staged. Verify child-process execution on target Android versions before public release.'
