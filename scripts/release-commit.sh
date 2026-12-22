#!/usr/bin/env bash
# Makes the commit a release tag points at: this commit plus the built dist/, on a
# detached HEAD so main stays free of build output. Games install that as it is.
# Run after `npm run build`, on a clean checkout. The release workflow does.
set -euo pipefail
cd "$(dirname "$0")/.."
test -z "$(git status --porcelain)" || { echo 'commit your changes first' >&2; exit 1; }
test -f dist/index.js || { echo 'run npm run build first' >&2; exit 1; }
version=$(node -p "require('./package.json').version")
git checkout -q --detach
# npm prepares a git dependency that has a build script: it would install every
# dev tool on the game's side. Nothing here needs building any more.
node -e "
  const fs = require('fs');
  const { scripts, devDependencies, ...pkg } = JSON.parse(fs.readFileSync('package.json', 'utf8'));
  fs.writeFileSync('package.json', JSON.stringify(pkg, null, 2) + '\n');
"
git rm -q --cached package-lock.json
git add -f dist package.json
git commit -qm "v$version, built"
git tag "v$version"
echo "v$version"
