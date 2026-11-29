// Prepares an updated CloudFront distribution config that serves one game privately.
// It makes NO AWS calls: it only reads the config you downloaded and writes a new file
// for you to review and apply.
//
//   node infrastructure/add-game-behavior.mjs <current.json> <new.json> \
//        --game who-is-who --oac <OAC_ID> --headers <POLICY_ID>
//
// Changes, and nothing else:
//   1. Adds an origin for the same bucket that signs requests with the OAC.
//   2. Adds a "/<game>*" behavior using that origin, HTTPS redirect, the existing
//      index function and the security headers policy.
import { readFileSync, writeFileSync } from 'node:fs';

const [currentPath, newPath, ...rest] = process.argv.slice(2);
const arg = (name) => rest[rest.indexOf(`--${name}`) + 1];
const game = arg('game');
const oac = arg('oac');
const headers = arg('headers');
if (!currentPath || !newPath || !game || !oac || !headers) {
  console.error('Usage: see the comment at the top of this file.');
  process.exit(1);
}

const { ETag, DistributionConfig: config } = JSON.parse(readFileSync(currentPath, 'utf8'));
const pattern = `/${game}*`;
const originId = `s3-private-${game}`;

const behaviors = config.CacheBehaviors.Items ?? [];
if (behaviors.some((b) => b.PathPattern === pattern) || config.Origins.Items.some((o) => o.Id === originId)) {
  console.error(`The distribution already has ${pattern} or origin ${originId}. Nothing written.`);
  process.exit(1);
}

// Clone existing entries so every field CloudFront requires is present.
const origin = structuredClone(config.Origins.Items[0]);
origin.Id = originId;
origin.OriginAccessControlId = oac;
origin.S3OriginConfig = { ...origin.S3OriginConfig, OriginAccessIdentity: '' };
config.Origins.Items.push(origin);
config.Origins.Quantity = config.Origins.Items.length;

const template = behaviors.find((b) => b.FunctionAssociations?.Quantity > 0);
if (!template) {
  console.error('No existing behavior with a function to copy from.');
  process.exit(1);
}
const behavior = structuredClone(template);
behavior.PathPattern = pattern;
behavior.TargetOriginId = originId;
behavior.ViewerProtocolPolicy = 'redirect-to-https';
behavior.Compress = true;
behavior.ResponseHeadersPolicyId = headers;
config.CacheBehaviors.Items = [...behaviors, behavior];
config.CacheBehaviors.Quantity = config.CacheBehaviors.Items.length;

writeFileSync(newPath, JSON.stringify(config, null, 2) + '\n');
console.log(`Wrote ${newPath}`);
console.log(`ETag to pass as --if-match: ${ETag}`);
console.log(`Added origin:   ${originId} -> ${origin.DomainName} (OAC ${oac})`);
console.log(`Added behavior: ${pattern} -> ${originId}`);
console.log(`  function:     ${behavior.FunctionAssociations.Items.map((f) => f.FunctionARN.split('/').pop()).join(', ')}`);
console.log(`  cache policy: ${behavior.CachePolicyId ?? '(legacy settings copied from ' + template.PathPattern + ')'}`);
console.log(`Existing behaviors untouched: ${behaviors.map((b) => b.PathPattern).join(', ')}`);
