#!/bin/sh
# Assemble out/Deckount.zip et out/update.json à partir de dist/.
set -eu
cd "$(dirname "$0")/.."
VERSION=$(node -p "require('./package.json').version")
[ "$VERSION" = "$(node -p "require('./plugin.json').version")" ] || {
  echo "Versions différentes dans package.json et plugin.json" >&2; exit 1; }
rm -rf out && mkdir -p out/Deckount/dist
cp dist/index.js out/Deckount/dist/
cp main.py plugin.json package.json README.md LICENSE out/Deckount/
(cd out && zip -qr Deckount.zip Deckount && rm -rf Deckount)
SHA=$(sha256sum out/Deckount.zip | cut -d' ' -f1)
printf '{"version":"%s","sha256":"%s"}\n' "$VERSION" "$SHA" > out/update.json
cat out/update.json
