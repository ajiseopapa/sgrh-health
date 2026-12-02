# 움트다 걸음 수(갤럭시) APK 빌드 — 결과는 ..\public\downloads\umteuda-steps.apk
#   powershell -ExecutionPolicy Bypass -File android\build-apk.ps1
# 도구: E:\tools\android-build (JDK 17 · Android SDK 36 · Gradle 8.13)
# 서명 키: E:\claude\sgrh-health-backups\android-signing (저장소 밖, 커밋 금지)
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$tools = 'E:\tools\android-build'
$env:JAVA_HOME = Join-Path $tools 'jdk-17.0.21.1+2'
$env:ANDROID_HOME = Join-Path $tools 'sdk'
$env:Path = "$env:JAVA_HOME\bin;$env:Path"
# 윈도우 JDK는 내부 통신에 임시 폴더를 씀 — 경로가 길거나 특이하면 'loopback connection' 오류가 나서 짧은 폴더로 고정
$tmp = Join-Path $tools 'tmp'
New-Item -ItemType Directory -Force $tmp | Out-Null
$env:TEMP = $tmp; $env:TMP = $tmp
$env:GRADLE_OPTS = "-Djdk.net.unixdomain.tmpdir=$($tmp -replace '\\','/') -Djava.io.tmpdir=$($tmp -replace '\\','/')"
$env:JAVA_TOOL_OPTIONS = "-Djdk.net.unixdomain.tmpdir=$($tmp -replace '\\','/')"

Copy-Item 'E:\claude\sgrh-health-backups\android-signing\keystore.properties' (Join-Path $here 'keystore.properties') -Force
Set-Content -Path (Join-Path $here 'local.properties') -Value ("sdk.dir=" + ($env:ANDROID_HOME -replace '\\', '/')) -Encoding ascii

Push-Location $here
try {
  & (Join-Path $tools 'gradle-8.13\bin\gradle.bat') --no-daemon -q assembleRelease
  if ($LASTEXITCODE -ne 0) { throw "gradle failed ($LASTEXITCODE)" }
} finally { Pop-Location }

$apk = Join-Path $here 'app\build\outputs\apk\release\app-release.apk'
$out = Join-Path $here '..\public\downloads'
New-Item -ItemType Directory -Force $out | Out-Null
Copy-Item $apk (Join-Path $out 'umteuda-steps.apk') -Force
Get-Item (Join-Path $out 'umteuda-steps.apk') | Select-Object FullName, Length
