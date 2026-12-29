# Sourced by every script: use the project-local Node (scripts/get-node.sh) if present.
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
if [ -x "$ROOT/.tools/node/bin/node" ]; then
  export PATH="$ROOT/.tools/node/bin:$PATH"
fi
export PATH="$ROOT/node_modules/.bin:$PATH"
