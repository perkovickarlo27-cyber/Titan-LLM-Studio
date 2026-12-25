# LLVM/Clang toolchain for native Windows ARM64 llama.cpp builds.
# Based on the upstream llama.cpp Windows ARM64 toolchain:
# https://github.com/ggml-org/llama.cpp/blob/master/cmake/arm64-windows-llvm.cmake

set(CMAKE_SYSTEM_NAME Windows)
set(CMAKE_SYSTEM_PROCESSOR arm64)

set(_titan_target arm64-pc-windows-msvc)

# Use clang-cl because the MSVC-target build flags supplied by the Rust
# cmake/cc crates include MSVC switches such as /nologo (or -nologo).
# clang.exe uses GNU-style driver parsing and rejects those switches.
set(CMAKE_C_COMPILER clang-cl)
set(CMAKE_CXX_COMPILER clang-cl)

set(CMAKE_C_COMPILER_TARGET   ${_titan_target})
set(CMAKE_CXX_COMPILER_TARGET ${_titan_target})
set(CMAKE_ASM_COMPILER_TARGET ${_titan_target})

# Keep a conservative ARMv8 baseline so the installer remains usable on
# Windows ARM64 hardware beyond the CI runner generation.
set(_titan_arch_flags "-march=armv8-a -fvectorize -ffp-model=fast -fno-finite-math-only")
set(_titan_warn_flags "-Wno-format -Wno-unused-variable -Wno-unused-function -Wno-gnu-zero-variadic-macro-arguments")

set(CMAKE_C_FLAGS_INIT   "${_titan_arch_flags} ${_titan_warn_flags}")
set(CMAKE_CXX_FLAGS_INIT "${_titan_arch_flags} ${_titan_warn_flags}")

# llama.cpp uses C++ exceptions in GGUF parsing. clang-cl disables them unless
# the MSVC-compatible exception model is explicitly enabled.
set(CMAKE_CXX_FLAGS "${CMAKE_CXX_FLAGS} /EHsc" CACHE STRING "Titan ARM64 C++ flags" FORCE)
