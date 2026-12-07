#!/usr/bin/env bash
# Run an admin command against a deployed stack's table and bucket, from this computer.
#
#   STACK=inventory-production scripts/admin.sh migrate .dev/dump.json ../inventory-app/data/photos   one-time: load the first app's data
#   STACK=inventory-production scripts/admin.sh backup                                               write a backup now
#   STACK=inventory-production scripts/admin.sh restore edited.xlsx                                  load edits from an exported workbook
set -euo pipefail
cd "$(dirname "$0")/.."
STACK=${STACK:?set STACK=inventory-staging or STACK=inventory-production}
REGION=${REGION:-eu-west-1}
out() { aws cloudformation describe-stacks --stack-name "$STACK" --region "$REGION" \
  --query "Stacks[0].Outputs[?OutputKey=='$1'].OutputValue" --output text; }
export AWS_REGION=$REGION TABLE_NAME=$(out TableName) BUCKET_NAME=$(out BucketName)
export APP_URL=${APP_URL:-$(out FrontendUrl)}
exec go run ./cmd/inventory "$@"
