// Build the alternate installation from the same entry point and asset settings as PCBJam.
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import ts from 'typescript';

const [profilePath, output] = process.argv.slice(2);
const profile = JSON.parse(readFileSync(profilePath, 'utf8'));
const base = ts.readConfigFile('wrangler.jsonc', ts.sys.readFile);
if (base.error) throw new Error('Invalid wrangler.jsonc');
if (!Array.isArray(profile.pipelines) || !profile.pipelines.length ||
    !profile.pipelines.every(id => typeof id === 'string' && /^[a-z][a-z0-9-]{0,62}$/.test(id))) {
    throw new Error('Profile requires pipeline slugs');
}
const { $schema, ...config } = base.config;
const vars = {
    PIPELINES: profile.pipelines,
    SCREENSHOTS_S3_BUCKET: profile.bucket,
    BASELINES_PREFIX: 'baselines/',
    ...(profile.allow_legacy_prune === true ? { ALLOW_LEGACY_PRUNE: true } : {}),
};
if (resolve(profilePath) === resolve('profiles/pcbjam.json') &&
    (profile.account_id !== config.account_id || profile.name !== config.name || !isDeepStrictEqual(vars, config.vars))) {
    throw new Error('PCBJam profile differs from the pinned wrangler.jsonc target');
}
writeFileSync(output, JSON.stringify({
    ...config,
    main: resolve(config.main),
    assets: { ...config.assets, directory: resolve(config.assets.directory) },
    name: profile.name,
    account_id: profile.account_id,
    vars,
}));
