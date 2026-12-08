# Prepara la terminal ACTUAL para compilar la app (no cambia nada del sistema).
# Uso:  . .\scripts\entorno-android.ps1
$env:JAVA_HOME    = (Get-ChildItem "$env:LOCALAPPDATA\Java" -Directory | Where-Object Name -like 'jdk-17*' | Select-Object -First 1).FullName
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
$env:ANDROID_SDK_ROOT = $env:ANDROID_HOME
$node22 = (Get-ChildItem "$env:LOCALAPPDATA\nodejs22" -Directory | Select-Object -First 1).FullName
$env:Path = "$node22;$env:JAVA_HOME\bin;$env:ANDROID_HOME\platform-tools;$env:ANDROID_HOME\cmdline-tools\latest\bin;$env:Path"
Write-Host "JAVA_HOME=$env:JAVA_HOME`nANDROID_HOME=$env:ANDROID_HOME`nnode $(node -v)"
