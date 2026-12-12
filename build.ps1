# 构建 dist\bizhi.exe。只需要 Node.js；C# 编译器和运行库来自 Windows 自带的 .NET Framework。
param([string]$OutDir = 'dist')
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

$webView2Version = '1.0.4314.35'
$csc = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"

function Run($command) {
    Invoke-Expression $command
    if ($LASTEXITCODE -ne 0) { throw "失败: $command" }
}

if (-not (Test-Path node_modules)) { Run 'npm install --no-audit --no-fund --silent' }
Run 'npm run --silent check'
Run 'npm run --silent bundle'

$utf8 = New-Object System.Text.UTF8Encoding $false
$bundle = [IO.File]::ReadAllText("$PWD\.build\main.js", $utf8).Replace('</script', '<\/script')
$page = [IO.File]::ReadAllText("$PWD\web\index.html", $utf8).Replace('/*BUNDLE*/', $bundle)
[IO.File]::WriteAllText("$PWD\.build\index.html", $page, $utf8)

$sdk = ".build\webview2-$webView2Version"
if (-not (Test-Path $sdk)) {
    $zip = "$sdk.zip"
    Invoke-WebRequest -UseBasicParsing -OutFile $zip "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$webView2Version/microsoft.web.webview2.$webView2Version.nupkg"
    Expand-Archive $zip $sdk
    Remove-Item $zip
}
$core = (Get-ChildItem "$sdk\lib" -Recurse -Filter Microsoft.Web.WebView2.Core.dll | Select-Object -First 1).FullName
$loader = "$sdk\runtimes\win-x64\native\WebView2Loader.dll"

New-Item -ItemType Directory -Force $OutDir | Out-Null
$exe = Join-Path $OutDir 'bizhi.exe'
& $csc /nologo /target:winexe /platform:x64 /optimize+ /codepage:65001 "/out:$exe" `
    /win32manifest:host\app.manifest /resource:.build\index.html,index.html "/reference:$core" host\*.cs
if ($LASTEXITCODE -ne 0) { throw 'C# 编译失败' }
Copy-Item $core, $loader $OutDir
Copy-Item .build\index.html (Join-Path $OutDir 'preview.html')

$self = Start-Process $exe -ArgumentList '--check' -WindowStyle Hidden -Wait -PassThru
if ($self.ExitCode -ne 0) { throw '宿主自检失败' }

Get-ChildItem $OutDir | Select-Object Name, Length
