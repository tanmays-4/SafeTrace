#!/usr/bin/env bash
# Downloads the official Node.js LTS into .tools/node (no sudo, nothing installed system-wide)
# when the machine has no Node.js 22.18+. The download is checked against nodejs.org's SHA256 list.
set -euo pipefail
cd "$(dirname "$0")/.."
if command -v node >/dev/null && node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=18)?0:1)'; then
  exit 0
fi
[ -x .tools/node/bin/node ] && exit 0
V=v26.15.1
case "$(uname -m)" in x86_64) ARCH=x64 ;; aarch64|arm64) ARCH=arm64 ;; *) echo "Unsupported CPU: install Node.js 22.18+ yourself"; exit 1 ;; esac
OS=$(uname -s | tr '[:upper:]' '[:lower:]')
F="node-$V-$OS-$ARCH.tar.xz"
mkdir -p .tools && cd .tools
curl -sfLO "https://nodejs.org/dist/$V/$F"
curl -sfL "https://nodejs.org/dist/$V/SHASUMS256.txt" | grep " $F\$" | sha256sum -c -
tar xf "$F" && rm "$F" && rm -rf node && mv "node-$V-$OS-$ARCH" node
echo "Node $V installed in .tools/node"
