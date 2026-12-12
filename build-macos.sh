#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"

if [[ $(uname -s) != Darwin ]]; then
    echo '请在 macOS 上运行此脚本。' >&2
    exit 1
fi

if [[ ! -d node_modules ]]; then npm ci; fi
npm run --silent check
npm run --silent build:web

app=dist/bizhi.app
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
xcrun --sdk macosx swiftc -parse-as-library -O -target "$(uname -m)-apple-macosx13.0" macos/main.swift -o "$app/Contents/MacOS/bizhi"
cp macos/Info.plist "$app/Contents/Info.plist"
cp .build/site/index.html "$app/Contents/Resources/index.html"
cp .build/site/index.html dist/preview.html
codesign --force --sign - "$app"
codesign --verify --strict "$app"
echo "已生成 $app 和 dist/preview.html"
