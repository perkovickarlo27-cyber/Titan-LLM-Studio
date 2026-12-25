# llama.cpp uses std::filesystem; ship a consistent macOS 11+ baseline.
set(CMAKE_OSX_DEPLOYMENT_TARGET "11.0" CACHE STRING "Minimum supported macOS version" FORCE)
