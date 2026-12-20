#!/bin/sh
# Cloudflare に置く版を dist/ に作る。
# アプリに必要なファイルだけをコピーする（tools/・README などは入れない）。
# index.html は毎週の同期で上書きされ、push のたびに Cloudflare がこのスクリプトで作り直す。
set -e
cd "$(dirname "$0")/.."
rm -rf dist
mkdir -p dist/icons
cp index.html manifest.webmanifest sw.js dist/
cp icons/*.png dist/icons/
cp web/robots.txt dist/
echo "dist/ を作りました"
