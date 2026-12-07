#!/usr/bin/env bash
# Give someone an account. Cognito emails them a temporary password (valid 7 days); on first sign-in they
# choose their own. Their name is what the history shows (they can change it later in the app).
#
#   STACK=inventory-production scripts/invite.sh sam@example.org "Sam de Vries"
#   STACK=inventory-production scripts/invite.sh --resend sam@example.org        new temporary password
#
# Other account work (switch off, delete, list) is in the AWS console: Cognito > User pools > inventory-….
set -euo pipefail
STACK=${STACK:?set STACK=inventory-staging or STACK=inventory-production}
REGION=${REGION:-eu-west-1}
resend=()
if [ "${1:-}" = --resend ]; then resend=(--message-action RESEND); shift; fi
EMAIL=${1:?usage: $0 [--resend] EMAIL [NAME]}
NAME=${2:-}
POOL=$(aws cloudformation describe-stacks --stack-name "$STACK" --region "$REGION" \
  --query "Stacks[0].Outputs[?OutputKey=='UserPoolId'].OutputValue" --output text)
attrs=(Name=email,Value="$EMAIL" Name=email_verified,Value=true)
[ -n "$NAME" ] && attrs+=(Name=name,Value="$NAME")
aws cognito-idp admin-create-user --region "$REGION" --user-pool-id "$POOL" --username "$EMAIL" \
  --user-attributes "${attrs[@]}" --desired-delivery-mediums EMAIL "${resend[@]}" \
  --query 'User.{user:Username,status:UserStatus}' --output table
echo "Invitation sent to $EMAIL."
