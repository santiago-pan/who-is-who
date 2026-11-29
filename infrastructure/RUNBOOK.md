# AWS runbook — games.onepanfamily.com

Manual, command-by-command setup for the static hosting platform. **You run every
command yourself**; nothing here is executed by tooling or by Claude. Each step says
what it changes. Steps 0.x are read-only.

Target architecture: Route 53 → CloudFront (HTTPS, HTTP/2+3, security headers,
CloudFront Function for game entry paths) → private S3 bucket via Origin Access Control.
No compute, no database.

## As built (2026-11-29)

Step 0 found that the platform already existed and hosts other live games, so the
from-scratch steps below were **not** used. What was actually done:

| Resource | Value | Status |
|---|---|---|
| Hosted zone | `<HOSTED_ZONE_ID>` (onepanfamily.com) | Reused; A alias already existed |
| Certificate | ACM certificate in us-east-1 | Reused |
| Distribution | `<DISTRIBUTION_ID>` (`<distribution>.cloudfront.net`) | Reused; one origin and one behavior added |
| Bucket | `games.onepanfamily.com` (eu-west-1) | Reused |
| CloudFront Function | `IndexFunction` (existing) | Reused; appends `index.html` to extensionless paths |
| Origin Access Control | `<OAC_ID>` | Created |
| Response headers policy | `<HEADERS_POLICY_ID>` | Created from `response-headers-policy.json` |

Changes applied, in order:

1. `create-origin-access-control` (OAC above).
2. `create-response-headers-policy` (policy above).
3. `update-distribution`: added origin `s3-private-who-is-who` (same bucket, signed with
   the OAC) and behavior `/who-is-who*` (that origin, redirect to HTTPS, `IndexFunction`,
   `CachingOptimized`, the headers policy). Prepared with `add-game-behavior.mjs`.
4. `put-bucket-policy`: CloudFront may read `who-is-who/*` only, and only from this
   distribution (`bucket-policy.template.json`).
5. `npm run deploy`.

The other games (`/add-numbers/`, `/balloon-pop/`, `/colourmix/`, `/flip-match-game/`,
`/color-tap/`) were not changed. They are still served from the default origin through
public-read object ACLs, over HTTP or HTTPS, without security headers.

Possible follow-ups, each a separate decision because they affect the other games:

- Move every game to the private origin and block public access on the bucket.
- Redirect HTTP to HTTPS on the default behavior.
- Enable HTTP/3 (`HttpVersion: http2and3`) and add an AAAA alias record (IPv6 is enabled
  on the distribution but only an A record exists).
- `cloudfront-function.js` in this folder is unused; `IndexFunction` does the job.

To add another private game later: run `add-game-behavior.mjs` with its folder name,
apply the result with `update-distribution`, and add a statement for its prefix to the
bucket policy.

## From-scratch setup (reference only)

The commands use shell variables. Set them once per terminal session:

```bash
export AWS_PROFILE=<your-profile>
export BUCKET_REGION=<bucket-region, e.g. eu-west-1>
export DOMAIN=games.onepanfamily.com
export ZONE_NAME=onepanfamily.com
```

## Step 0 — Inspect what already exists (read-only)

Run these first and share the output (account IDs may be redacted). The answers decide
which later steps are needed, so nothing is duplicated.

```bash
aws sts get-caller-identity
```

```bash
aws route53 list-hosted-zones-by-name --dns-name "$ZONE_NAME" --query "HostedZones[?Name=='$ZONE_NAME.'].[Id,Name,Config.PrivateZone]" --output table
```

```bash
aws route53 list-resource-record-sets --hosted-zone-id <ZONE_ID> --query "ResourceRecordSets[?contains(Name,'games')]"
```

```bash
aws acm list-certificates --region us-east-1 --query "CertificateSummaryList[].[DomainName,CertificateArn,Status]" --output table
```

```bash
aws cloudfront list-distributions --query "DistributionList.Items[].[Id,DomainName,Aliases.Items[0],Origins.Items[0].DomainName]" --output table
```

```bash
aws s3api list-buckets --query "Buckets[].Name" --output table
```

```bash
aws cloudfront list-origin-access-controls --query "OriginAccessControlList.Items[].[Id,Name]" --output table
```

Decisions to make from the output:

| Question | If yes | If no |
|---|---|---|
| Public hosted zone for `onepanfamily.com` exists? | Reuse it; note `ZONE_ID` | Stop: DNS lives elsewhere, adjust step 7 |
| Certificate in `us-east-1` covering `games.onepanfamily.com` (or `*.onepanfamily.com`), status `ISSUED`? | Reuse it; skip step 2 | Do step 2 |
| Distribution already serving `games.onepanfamily.com`? | Reuse it; adapt steps 4–6 as an update | Do steps 4–6 |
| A dedicated games bucket exists? | Reuse it; verify step 1 settings | Do step 1 |

```bash
export ZONE_ID=<from step 0>
export ACCOUNT_ID=$(aws sts get-caller-identity --query Account --output text)
export BUCKET=onepanfamily-games-$ACCOUNT_ID
```

## Step 1 — S3 bucket (private, encrypted, versioned)

Creates one bucket. Nothing is public.

```bash
aws s3api create-bucket --bucket "$BUCKET" --region "$BUCKET_REGION" --create-bucket-configuration LocationConstraint="$BUCKET_REGION"
```

(For `us-east-1`, omit `--create-bucket-configuration`.)

```bash
aws s3api put-public-access-block --bucket "$BUCKET" --public-access-block-configuration BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true
```

```bash
aws s3api put-bucket-encryption --bucket "$BUCKET" --server-side-encryption-configuration '{"Rules":[{"ApplyServerSideEncryptionByDefault":{"SSEAlgorithm":"AES256"}}]}'
```

```bash
aws s3api put-bucket-versioning --bucket "$BUCKET" --versioning-configuration Status=Enabled
```

Expire old object versions after 30 days so versioning does not grow forever. Current
objects (including older hashed assets) are kept.

```bash
aws s3api put-bucket-lifecycle-configuration --bucket "$BUCKET" --lifecycle-configuration '{"Rules":[{"ID":"expire-noncurrent","Status":"Enabled","Filter":{},"NoncurrentVersionExpiration":{"NoncurrentDays":30},"AbortIncompleteMultipartUpload":{"DaysAfterInitiation":7}}]}'
```

## Step 2 — ACM certificate (us-east-1, DNS validation)

Skip if step 0 found an issued certificate.

```bash
aws acm request-certificate --region us-east-1 --domain-name "$DOMAIN" --validation-method DNS --query CertificateArn --output text
```

```bash
export CERT_ARN=<arn printed above>
```

```bash
aws acm describe-certificate --region us-east-1 --certificate-arn "$CERT_ARN" --query "Certificate.DomainValidationOptions[0].ResourceRecord"
```

Create the validation CNAME it prints (replace the two placeholders):

```bash
aws route53 change-resource-record-sets --hosted-zone-id "$ZONE_ID" --change-batch '{"Changes":[{"Action":"UPSERT","ResourceRecordSet":{"Name":"<RECORD_NAME>","Type":"CNAME","TTL":300,"ResourceRecords":[{"Value":"<RECORD_VALUE>"}]}}]}'
```

```bash
aws acm wait certificate-validated --region us-east-1 --certificate-arn "$CERT_ARN"
```

## Step 3 — Origin Access Control, CloudFront Function, headers policy

Three small, free resources. None affects traffic until a distribution uses them.

```bash
aws cloudfront create-origin-access-control --origin-access-control-config Name=onepanfamily-games-oac,SigningProtocol=sigv4,SigningBehavior=always,OriginAccessControlOriginType=s3 --query OriginAccessControl.Id --output text
```

```bash
export OAC_ID=<id printed above>
```

```bash
aws cloudfront create-function --name onepanfamily-games-router --function-config Comment="Game entry paths",Runtime=cloudfront-js-2.0 --function-code fileb://infrastructure/cloudfront-function.js --query "[FunctionSummary.FunctionMetadata.FunctionARN,ETag]" --output text
```

```bash
aws cloudfront publish-function --name onepanfamily-games-router --if-match <ETag printed above>
```

```bash
export FUNCTION_ARN=<function ARN printed above>
```

```bash
aws cloudfront create-response-headers-policy --response-headers-policy-config file://infrastructure/response-headers-policy.json --query ResponseHeadersPolicy.Id --output text
```

```bash
export HEADERS_POLICY_ID=<id printed above>
```

The Content-Security-Policy in `response-headers-policy.json` allows exactly the
endpoints the game uses: its own origin, plus `https://0.peerjs.com` and
`wss://0.peerjs.com` for PeerJS signaling (taken from the installed PeerJS 1.5.5
defaults). WebRTC media/data paths are not governed by `connect-src`. If you move to
another signaling server, update `connect-src`.

## Step 4 — CloudFront distribution

Fill the template, review the result, then create. This is the step that starts
serving traffic (still unreachable by name until step 7).

```bash
sed -e "s|__BUCKET__|$BUCKET|g" -e "s|__BUCKET_REGION__|$BUCKET_REGION|g" -e "s|__DOMAIN__|$DOMAIN|g" -e "s|__CERT_ARN__|$CERT_ARN|g" -e "s|__OAC_ID__|$OAC_ID|g" -e "s|__FUNCTION_ARN__|$FUNCTION_ARN|g" -e "s|__HEADERS_POLICY_ID__|$HEADERS_POLICY_ID|g" -e "s|__CALLER_REF__|games-$(date +%s)|g" infrastructure/distribution-config.template.json > /tmp/games-distribution.json
```

```bash
cat /tmp/games-distribution.json
```

```bash
aws cloudfront create-distribution --distribution-config file:///tmp/games-distribution.json --query "Distribution.[Id,DomainName,ARN]" --output text
```

```bash
export DIST_ID=<id> DIST_DOMAIN=<xxxx.cloudfront.net> DIST_ARN=<arn>
```

What the template configures: OAC to the S3 REST endpoint (not the website endpoint),
redirect HTTP→HTTPS, GET/HEAD only, compression, the managed `CachingOptimized` cache
policy, HTTP/2 and HTTP/3, IPv6, TLS 1.2+, the router function on viewer request and
the security headers policy. There is no global error-page fallback to `index.html`,
so missing assets return an error instead of HTML.

## Step 5 — Allow only this distribution to read the bucket

```bash
sed -e "s|__BUCKET__|$BUCKET|g" -e "s|__DIST_ARN__|$DIST_ARN|g" infrastructure/bucket-policy.template.json > /tmp/games-bucket-policy.json
```

```bash
aws s3api put-bucket-policy --bucket "$BUCKET" --policy file:///tmp/games-bucket-policy.json
```

## Step 6 — First upload and check on the CloudFront domain

Put the values in `.env` (`GAMES_BUCKET`, `CLOUDFRONT_DISTRIBUTION_ID`, `AWS_PROFILE`,
`AWS_REGION`), then:

```bash
aws cloudfront wait distribution-deployed --id "$DIST_ID"
```

```bash
npm run deploy
```

The final URL check in the deploy script fails until DNS exists (step 7); that is
expected on the first run. Verify on the CloudFront domain instead:

```bash
curl -sI "https://$DIST_DOMAIN/who-is-who/" | head -20
```

Expect `HTTP/2 200`, `content-type: text/html` and the security headers. A missing
asset must not return HTML:

```bash
curl -s -o /dev/null -w "%{http_code}\n" "https://$DIST_DOMAIN/who-is-who/assets/nope.js"
```

Expect `403` (S3 hides missing keys from callers without list permission).

## Step 7 — DNS

`Z2FDTNDATAQYW2` is the fixed hosted zone ID of every CloudFront distribution.

```bash
aws route53 change-resource-record-sets --hosted-zone-id "$ZONE_ID" --change-batch "{\"Changes\":[{\"Action\":\"UPSERT\",\"ResourceRecordSet\":{\"Name\":\"$DOMAIN\",\"Type\":\"A\",\"AliasTarget\":{\"HostedZoneId\":\"Z2FDTNDATAQYW2\",\"DNSName\":\"$DIST_DOMAIN\",\"EvaluateTargetHealth\":false}}},{\"Action\":\"UPSERT\",\"ResourceRecordSet\":{\"Name\":\"$DOMAIN\",\"Type\":\"AAAA\",\"AliasTarget\":{\"HostedZoneId\":\"Z2FDTNDATAQYW2\",\"DNSName\":\"$DIST_DOMAIN\",\"EvaluateTargetHealth\":false}}}]}"
```

## Step 8 — Production verification

```bash
curl -sI "https://$DOMAIN/who-is-who/?room=K7X92BQM" | head -20
```

Then, by hand:

1. Open `https://games.onepanfamily.com/who-is-who/` on a computer and create a game.
2. Scan the QR code with a phone on the same Wi-Fi. Approve, play a round.
3. Repeat with the phone on mobile data (different network).
4. Open the browser console on both and confirm there are no CSP violations.

## Rollback

Deployments never delete files, and the bucket is versioned. To roll back the app,
re-upload a previous `index.html` version (or redeploy an earlier commit). To take the
site down, disable the distribution; to remove everything, delete in reverse order:
DNS records, distribution, function/policy/OAC, certificate, bucket.

## Future: CDK

Once this setup is stable it can be imported into an AWS CDK (TypeScript) app for
repeatable management. That was deferred so the first release could be created and
reviewed by hand.
