import { describe, expect, it } from 'vitest';
import { baselinesHistoryKey, casKey, isAllowedProxyKey, runImageKey, runMetaKey } from '../shared/keys';

const allowed = (key: string) => isAllowedProxyKey(key, ['pcbjam', 'closed-stack']);
const SHA = 'ab'.repeat(32);

describe('isAllowedProxyKey', () => {
    it('allows CAS pngs and run image pngs', () => {
        expect(allowed(casKey(SHA))).toBe(true);
        expect(allowed(runImageKey('pcbjam', '12345', 'chromium', '01-loading.png'))).toBe(true);
        expect(allowed(runImageKey('closed-stack', '999', 'firefox-dom', 'web-login.png'))).toBe(true);
    });

    it('serves only configured run pipelines on a separate install', () => {
        expect(isAllowedProxyKey('runs/demo/42/chromium/test.png', ['demo'])).toBe(true);
        expect(isAllowedProxyKey('runs/pcbjam/42/chromium/test.png', ['demo'])).toBe(false);
    });

    it('rejects everything else', () => {
        expect(allowed('')).toBe(false);
        expect(allowed('baselines/pcbjam/manifest.json')).toBe(false);
        expect(allowed(runMetaKey('pcbjam', '12345'))).toBe(false);
        expect(allowed(baselinesHistoryKey('baselines/', 'pcbjam', '2026-08-19T00:00:00.000Z', '1'))).toBe(false);
        expect(allowed(`sha256/${SHA}.png.json`)).toBe(false);
        expect(allowed(`sha256/${'A'.repeat(64)}.png`)).toBe(false); // uppercase hex
        expect(allowed('runs/pcbjam/12345/chromium/../../secrets.png')).toBe(false);
        expect(allowed('runs/other/12345/chromium/a.png')).toBe(false); // unknown pipeline
        expect(allowed('runs/pcbjam/12x45/chromium/a.png')).toBe(false); // non-numeric run id
        expect(allowed('runs/pcbjam/12345/chromium/meta.json')).toBe(false);
    });

    it('history keys stay in the URL-safe charset (no colons/dots from the ISO stamp)', () => {
        const key = baselinesHistoryKey('baselines/', 'pcbjam', '2026-08-19T12:34:56.789Z', '42');
        expect(key).toBe('baselines/pcbjam/history/2026-08-19T12-34-56-789Z-42.json');
    });
});
