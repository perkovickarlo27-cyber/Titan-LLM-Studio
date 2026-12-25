# Keep the nested Vulkan shader ExternalProject on the same working MSVC + Ninja toolchain.
set(CMAKE_C_COMPILER cl CACHE FILEPATH "MSVC C compiler" FORCE)
set(CMAKE_CXX_COMPILER cl CACHE FILEPATH "MSVC C++ compiler" FORCE)
if(NOT DEFINED ENV{TITAN_NINJA_EXECUTABLE} OR "$ENV{TITAN_NINJA_EXECUTABLE}" STREQUAL "")
  message(FATAL_ERROR "TITAN_NINJA_EXECUTABLE must point to the installed ninja.exe")
endif()
set(CMAKE_MAKE_PROGRAM "$ENV{TITAN_NINJA_EXECUTABLE}" CACHE FILEPATH "Pinned Ninja executable" FORCE)
