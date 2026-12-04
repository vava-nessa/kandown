#!/bin/sh
# 📖 Build only after the test suite is green, then check the built page.
# Run with dependencies installed from the lockfile:
#   npx -y pnpm@9 install --frozen-lockfile && sh scripts/build-tested.sh
# Steps: tests → version → web bundle → CLI bundle → checks on dist/index.html.
set -e
cd "$(dirname "$0")/.."

VERSION=$(node -p "require('./package.json').version")
echo "== Tests (version $VERSION)"
./node_modules/.bin/vitest run --reporter=dot

echo "== Build"
node scripts/inject-version.js
./node_modules/.bin/vite build
./node_modules/.bin/tsup

echo "== Checks"
node -e "
const html = require('fs').readFileSync('dist/index.html', 'utf8');
const broken = html.split('(?\\\\x3C').length - 1;
if (broken) { console.error('dist/index.html: ' + broken + ' escaped lookbehind(s) (?\\\\x3C left: blank page'); process.exit(1); }
if (!html.includes('$VERSION')) { console.error('dist/index.html does not contain version $VERSION'); process.exit(1); }
console.log('dist/index.html ok: version $VERSION, no escaped lookbehind');
"
node bin/kandown.js --version
