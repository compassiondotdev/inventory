#!/usr/bin/env bash
# Deploy from this computer (GitHub Actions normally does this, see .github/workflows/deploy.yml).
# Needs: AWS credentials for the account, Go, Node.js.
#
#   scripts/deploy.sh staging
#   scripts/deploy.sh production
#   scripts/deploy.sh github        the shared GitHub access + resource group stack (once)
set -euo pipefail
cd "$(dirname "$0")/../infra"
case "${1:-}" in
  staging|production) STACK="inventory-$1" ;;
  github) STACK="compassiondotdev-github" ;;
  *) echo "usage: $0 staging|production|github" >&2; exit 2 ;;
esac
npm ci --no-audit --no-fund --loglevel=error
npx cdk deploy "$STACK" --outputs-file outputs.json
