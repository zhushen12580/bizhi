#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"

if [[ $(uname -s) != Darwin ]]; then
    echo '请在 macOS 上运行此脚本。' >&2
    exit 1
fi

if [[ ! -d node_modules ]]; then npm ci; fi
npm run --silent check
npm run --silent bundle

node <<'NODE'
const fs = require('node:fs');
const bundle = fs.readFileSync('.build/main.js', 'utf8').replaceAll('</script', '<\\/script');
const page = fs.readFileSync('web/index.html', 'utf8').replace('/*BUNDLE*/', () => bundle);
fs.writeFileSync('.build/index.html', page);
NODE

app=dist/bizhi.app
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
xcrun --sdk macosx swiftc -parse-as-library -O -target "$(uname -m)-apple-macosx13.0" macos/main.swift -o "$app/Contents/MacOS/bizhi"
cp macos/Info.plist "$app/Contents/Info.plist"
cp .build/index.html "$app/Contents/Resources/index.html"
cp .build/index.html dist/preview.html
codesign --force --sign - "$app"
codesign --verify --strict "$app"
echo "已生成 $app 和 dist/preview.html"
