#!/usr/bin/env bash
# Deploys the built game to s3://$GAMES_BUCKET/who-is-who/ and refreshes CloudFront.
# Run it yourself (npm run deploy). It asks for confirmation before changing anything.
set -euo pipefail
cd "$(dirname "$0")/.."

PREFIX="who-is-who"

if [[ -f .env ]]; then
  set -a; source .env; set +a
fi
: "${GAMES_BUCKET:?Set GAMES_BUCKET in .env}"
: "${CLOUDFRONT_DISTRIBUTION_ID:?Set CLOUDFRONT_DISTRIBUTION_ID in .env}"
: "${GAMES_DOMAIN:?Set GAMES_DOMAIN in .env}"
# Empty values in .env must not override the AWS CLI defaults.
[[ -z "${AWS_PROFILE:-}" ]] && unset AWS_PROFILE
[[ -z "${AWS_REGION:-}" ]] && unset AWS_REGION

echo "==> 1/6 Quality checks"
npm run check

echo "==> 2/6 Production build"
npm run build

echo
echo "About to upload dist/ to s3://${GAMES_BUCKET}/${PREFIX}/"
echo "and invalidate /${PREFIX}* entry points on distribution ${CLOUDFRONT_DISTRIBUTION_ID}"
echo "using AWS identity:"
aws sts get-caller-identity --query Arn --output text
read -r -p "Continue? [y/N] " answer
[[ "$answer" == "y" || "$answer" == "Y" ]] || { echo "Aborted. Nothing was changed."; exit 1; }

# No --delete anywhere: older hashed assets stay available for clients holding cached
# HTML, and nothing outside this game's prefix is ever touched.
echo "==> 3/6 Hashed assets (immutable, cached for a year)"
aws s3 cp dist/assets "s3://${GAMES_BUCKET}/${PREFIX}/assets" --recursive \
  --exclude "*.map" \
  --cache-control "public,max-age=31536000,immutable"

echo "==> 4/6 Other static files (short cache)"
aws s3 cp dist "s3://${GAMES_BUCKET}/${PREFIX}" --recursive \
  --exclude "assets/*" --exclude "index.html" --exclude "zh/index.html" --exclude "es/index.html" \
  --cache-control "public,max-age=3600"

echo "==> 5/6 index.html and its Chinese and Spanish pages last (always revalidated), then invalidate entry points"
for page in index.html zh/index.html es/index.html; do
  aws s3 cp "dist/${page}" "s3://${GAMES_BUCKET}/${PREFIX}/${page}" \
    --cache-control "no-cache" --content-type "text/html; charset=utf-8"
done
aws cloudfront create-invalidation --distribution-id "${CLOUDFRONT_DISTRIBUTION_ID}" \
  --paths "/${PREFIX}" "/${PREFIX}/" "/${PREFIX}/index.html" "/${PREFIX}/zh/*" "/${PREFIX}/es/*" "/${PREFIX}/favicon.svg" "/${PREFIX}/portraits/*" \
  --query Invalidation.Id --output text

echo "==> 6/6 Verify https://${GAMES_DOMAIN}/${PREFIX}/"
sleep 5
status=$(curl -s -o /dev/null -w "%{http_code}" "https://${GAMES_DOMAIN}/${PREFIX}/")
if [[ "$status" == "200" ]]; then
  echo "OK (HTTP 200)"
else
  echo "Unexpected HTTP status: ${status}"; exit 1
fi
