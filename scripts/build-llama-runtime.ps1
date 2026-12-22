$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$Src = Join-Path $Root '.build\llama.cpp'
$BuildSetting = if ($env:LLAMA_CPP_BUILD) { $env:LLAMA_CPP_BUILD } else { '.build\llama-build' }
$Build = if ([System.IO.Path]::IsPathRooted($BuildSetting)) { $BuildSetting } else { Join-Path $Root $BuildSetting }
$Out = Join-Path $Root 'native-app\src-tauri\resources'
$MachineArch = [System.Runtime.InteropServices.RuntimeInformation]::OSArchitecture.ToString().ToLowerInvariant()
$ExpectedRunnerArch = if ($env:TITAN_EXPECTED_RUNNER_ARCH) { $env:TITAN_EXPECTED_RUNNER_ARCH.ToLowerInvariant() } elseif ($env:TITAN_EXPECTED_ARCH) { $env:TITAN_EXPECTED_ARCH.ToLowerInvariant() } else { '' }
if ($ExpectedRunnerArch -and $MachineArch -ne $ExpectedRunnerArch) { throw "Runner architecture mismatch: expected $ExpectedRunnerArch, got $MachineArch" }
$Ref = if ($env:LLAMA_CPP_REF) { $env:LLAMA_CPP_REF } else { 'v1.2.0' }
New-Item -ItemType Directory -Force -Path (Join-Path $Root '.build'), $Out | Out-Null
if (!(Test-Path (Join-Path $Src '.git'))) { git clone --depth 1 --branch $Ref https://github.com/ggml-org/llama.cpp.git $Src } else { git -C $Src fetch --depth 1 origin $Ref; git -C $Src checkout --detach FETCH_HEAD }
$Backend = if ($env:TITAN_BACKEND) { $env:TITAN_BACKEND.ToLowerInvariant() } else { 'cpu' }
$RuntimeFile = if ($env:TITAN_RUNTIME_FILENAME) { $env:TITAN_RUNTIME_FILENAME } else { 'llama-server.exe' }
if ([System.IO.Path]::GetFileName($RuntimeFile) -ne $RuntimeFile -or !$RuntimeFile.EndsWith('.exe')) { throw "Invalid Windows runtime output filename '$RuntimeFile'." }
$CMakeArch = if ($env:TITAN_CMAKE_ARCH) { $env:TITAN_CMAKE_ARCH } elseif ($MachineArch -eq 'arm64') { 'ARM64' } else { 'X64' }
$ExpectedTargetArch = if ($env:TITAN_EXPECTED_TARGET_ARCH) { $env:TITAN_EXPECTED_TARGET_ARCH.ToLowerInvariant() } else { switch ($CMakeArch) { 'Win32' { 'x86' } 'X64' { 'x64' } 'ARM64' { 'arm64' } default { throw "Unsupported CMake architecture '$CMakeArch'" } } }
$GgmlNative = if ($MachineArch -eq 'arm64') { 'ON' } else { 'OFF' }
$Args = @('-S',$Src,'-B',$Build,'-A',$CMakeArch,'-DCMAKE_BUILD_TYPE=Release','-DLLAMA_BUILD_SERVER=ON','-DLLAMA_BUILD_TESTS=OFF','-DLLAMA_BUILD_EXAMPLES=OFF','-DLLAMA_CURL=OFF',"-DGGML_NATIVE=$GgmlNative",'-DGGML_OPENMP=OFF','-DBUILD_SHARED_LIBS=OFF','-DCMAKE_MSVC_RUNTIME_LIBRARY=MultiThreaded')
# MSVC x86 does not provide the 64-bit BMI2 PDEP intrinsic used by one llama.cpp kernel.
if ($CMakeArch -eq 'Win32') { $Args += '-DGGML_BMI2=OFF' }
if ($Backend -eq 'vulkan') { if (!$env:VULKAN_SDK -or !(Test-Path $env:VULKAN_SDK)) { throw 'Vulkan backend selected, but VULKAN_SDK is not installed.' }; $Args += '-DGGML_VULKAN=ON' } elseif ($Backend -eq 'cpu') { $Args += @('-DGGML_VULKAN=OFF','-DGGML_CUDA=OFF','-DGGML_HIP=OFF') } else { throw "Unsupported Windows backend '$Backend'. This build script supports cpu or vulkan." }
cmake @Args
if ($LASTEXITCODE -ne 0) { throw 'CMake configuration failed.' }
cmake --build $Build --config Release --target llama-server --parallel
if ($LASTEXITCODE -ne 0) { throw 'llama-server compilation failed.' }
$Bin = Join-Path $Build 'bin\Release\llama-server.exe'
if (!(Test-Path $Bin)) { $Bin = Join-Path $Build 'bin\llama-server.exe' }
if (!(Test-Path $Bin)) { throw 'llama-server.exe output not found' }
function Get-PeMachine([string]$Path) {
  $stream = [System.IO.File]::OpenRead($Path)
  try {
    $reader = [System.IO.BinaryReader]::new($stream)
    if ($reader.ReadUInt16() -ne 0x5A4D) { throw "Not a PE executable: $Path" }
    $stream.Position = 0x3C
    $peOffset = $reader.ReadInt32()
    $stream.Position = $peOffset
    if ($reader.ReadUInt32() -ne 0x00004550) { throw "Invalid PE signature: $Path" }
    return [int]$reader.ReadUInt16()
  } finally { $stream.Dispose() }
}
$ExpectedMachine = switch ($ExpectedTargetArch) { 'x86' { 0x014c } 'x64' { 0x8664 } 'arm64' { 0xaa64 } default { throw "Unknown target architecture '$ExpectedTargetArch'" } }
$ActualMachine = Get-PeMachine $Bin
if ($ActualMachine -ne $ExpectedMachine) { throw ("llama-server architecture mismatch: expected {0} (0x{1:X4}), got 0x{2:X4}" -f $ExpectedTargetArch,$ExpectedMachine,$ActualMachine) }
$Destination = Join-Path $Out $RuntimeFile
Copy-Item $Bin $Destination -Force
if ($Backend -eq 'vulkan' -and $MachineArch -eq 'x64') {
  $OpenSslDirs = @()
  if ($env:OPENSSL_ROOT_DIR) { $OpenSslDirs += (Join-Path $env:OPENSSL_ROOT_DIR 'bin') }
  if ($env:ProgramFiles) {
    $OpenSslDirs += (Join-Path $env:ProgramFiles 'OpenSSL-Win64\bin')
    $OpenSslDirs += (Join-Path $env:ProgramFiles 'Git\mingw64\bin')
  }
  if ($env:ProgramFilesX86) { $OpenSslDirs += (Join-Path $env:ProgramFilesX86 'OpenSSL-Win32\bin') }
  foreach ($Dll in @('libssl-3-x64.dll','libcrypto-3-x64.dll')) {
    $Candidate = $OpenSslDirs | Where-Object { Test-Path (Join-Path $_ $Dll) } | Select-Object -First 1
    if ($Candidate) {
      Copy-Item (Join-Path $Candidate $Dll) (Join-Path $Out $Dll) -Force
      Write-Host "Bundled GPU runtime dependency: $Dll"
    } else {
      Write-Warning "$Dll was not found on the build runner. Titan Core will block the GPU worker before launch and use the CPU runtime instead."
    }
  }
}
if ($Backend -eq 'vulkan' -and $MachineArch -eq 'x64') {
  $OpenSslDirs = @()
  if ($env:OPENSSL_ROOT_DIR) { $OpenSslDirs += (Join-Path $env:OPENSSL_ROOT_DIR 'bin') }
  if ($env:ProgramFiles) {
    $OpenSslDirs += (Join-Path $env:ProgramFiles 'OpenSSL-Win64\bin')
    $OpenSslDirs += (Join-Path $env:ProgramFiles 'Git\mingw64\bin')
  }
  if ($env:ProgramFilesX86) { $OpenSslDirs += (Join-Path $env:ProgramFilesX86 'OpenSSL-Win32\bin') }
  foreach ($Dll in @('libssl-3-x64.dll','libcrypto-3-x64.dll')) {
    $Candidate = $OpenSslDirs | Where-Object { Test-Path (Join-Path $_ $Dll) } | Select-Object -First 1
    if ($Candidate) {
      Copy-Item (Join-Path $Candidate $Dll) (Join-Path $Out $Dll) -Force
      Write-Host "Bundled GPU runtime dependency: $Dll"
    } else {
      Write-Warning "$Dll was not found on the build runner. Titan Core will block the GPU worker before launch and use the CPU runtime instead."
    }
  }
}
if ($Backend -eq 'vulkan') {
  # The SDK installer may register its Vulkan loader under Windows\System32 instead of SDK\Bin.
  # Bundle it when available; otherwise the user's graphics driver supplies the standard loader.
  $Loader = Get-ChildItem -Path $env:VULKAN_SDK -Filter 'vulkan-1.dll' -File -Recurse -ErrorAction SilentlyContinue | Select-Object -First 1
  if (!$Loader) {
    $SystemLoader = Join-Path $env:WINDIR 'System32\vulkan-1.dll'
    if (Test-Path $SystemLoader) { $Loader = Get-Item $SystemLoader }
  }
  if ($Loader) {
    Copy-Item $Loader.FullName (Join-Path $Out 'vulkan-1.dll') -Force
    Write-Host "Bundled Vulkan loader: $($Loader.FullName)"
  } else {
    Write-Warning 'Vulkan loader is not present on this build runner. The Vulkan runtime will use the loader installed with the end-user graphics driver.'
  }
}
Copy-Item (Join-Path $Src 'LICENSE') (Join-Path $Out 'llama.cpp-LICENSE.txt') -Force
& $Destination --version
if ($LASTEXITCODE -ne 0) { throw "$RuntimeFile failed its version smoke test." }
if ($Backend -eq 'vulkan') { & $Destination --list-devices; if ($LASTEXITCODE -ne 0) { throw 'Vulkan runtime device enumeration failed.' } }
Get-FileHash $Destination -Algorithm SHA256 | Format-List
Write-Host "Verified llama.cpp $Backend runtime: $Destination ($ExpectedTargetArch)"
