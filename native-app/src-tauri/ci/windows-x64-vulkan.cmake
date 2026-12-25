# Keep the nested Vulkan shader ExternalProject on the same verified MSVC + Ninja toolchain.
set(CMAKE_C_COMPILER cl CACHE FILEPATH "MSVC C compiler" FORCE)
set(CMAKE_CXX_COMPILER cl CACHE FILEPATH "MSVC C++ compiler" FORCE)

if(NOT DEFINED ENV{TITAN_NINJA_EXECUTABLE} OR "$ENV{TITAN_NINJA_EXECUTABLE}" STREQUAL "")
  message(FATAL_ERROR "TITAN_NINJA_EXECUTABLE is empty. Resolve a real Ninja executable before configuring Titan.")
endif()

set(_titan_ninja "$ENV{TITAN_NINJA_EXECUTABLE}")
if(NOT EXISTS "${_titan_ninja}" OR IS_DIRECTORY "${_titan_ninja}")
  message(FATAL_ERROR "The configured Ninja executable does not exist or is not a file: ${_titan_ninja}. Check the Windows runner toolchain setup.")
endif()
if(_titan_ninja MATCHES " ")
  message(FATAL_ERROR "Ninja must use a path without spaces so nested Vulkan ExternalProjects do not depend on unavailable Windows 8.3 aliases: ${_titan_ninja}")
endif()

set(CMAKE_MAKE_PROGRAM "${_titan_ninja}" CACHE FILEPATH "Verified Ninja executable" FORCE)
