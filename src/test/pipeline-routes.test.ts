import { afterEach, expect, it, vi } from 'vitest';
import app from '../worker';
import { createSessionValue, SESSION_COOKIE } from '../worker/auth';
import type { Env } from '../worker/env';
import { S3 } from '../worker/s3';
import pcbjam from './fixtures/pcbjam.meta.json';
import closedStack from './fixtures/closed-stack.meta.json';

// Exercise the normal authenticated HTTP routes. S3 is the only external dependency.
const env: Env = {
    PIPELINES: ['pcbjam', 'closed-stack'], ALLOW_LEGACY_PRUNE: true,
    BASELINES_PREFIX: 'baselines/', SCREENSHOTS_S3_BUCKET: 'fixture',
    SCREENSHOTS_S3_ENDPOINT: 'https://test.invalid', SCREENSHOTS_S3_ACCESS_KEY_ID: 'fixture',
    SCREENSHOTS_S3_SECRET_ACCESS_KEY: 'fixture', GITHUB_CLIENT_ID: 'test', GITHUB_CLIENT_SECRET: 'test',
    SESSION_SECRET: 'local-test-secret', ALLOWED_EMAILS: 'reviewer@example.test',
};
afterEach(() => vi.restoreAllMocks());

it.each([pcbjam, closedStack])('serves the existing $pipeline run and deep link', async meta => {
    const { pipeline, runId } = meta;
    const prefix = `runs/${pipeline}/${runId}/`;
    const shot = meta.screenshots[0]!;
    const png = prefix + shot.engine + '/' + shot.name;
    const manifest = { version: 3, pipeline, storage: { bucket: 'fixture', keyPrefix: 'sha256/' },
        updatedAt: meta.uploadedAt, updatedBy: 'seed', screenshots: [shot] };
    vi.spyOn(S3.prototype, 'list').mockResolvedValue({ prefixes: [prefix], cursor: null, objects: [] });
    vi.spyOn(S3.prototype, 'getText').mockImplementation(async key => {
        if (key === prefix + 'meta.json') return { text: JSON.stringify(meta), etag: '"meta"' };
        if (key === `baselines/${pipeline}/manifest.json`) return { text: JSON.stringify(manifest), etag: '"baseline"' };
        return null;
    });
    const stream = vi.spyOn(S3.prototype, 'getResponse').mockResolvedValue(new Response('image bytes'));
    const session = await createSessionValue(env.SESSION_SECRET, env.ALLOWED_EMAILS, Date.now());
    const get = (path: string) => app.request('/api' + path, { headers: { cookie: SESSION_COOKIE + '=' + session } }, env);
    const runs = '/pipelines/' + pipeline + '/runs';
    expect(await (await get(runs)).json()).toMatchObject({ runs: [{ runId, live: { added: 0, changed: 0, removed: 0 } }] });
    expect(await (await get(runs + '/' + runId)).json()).toMatchObject({ meta, diffPlan: [{ status: 'same-sha' }] });
    expect((await get('/image?key=' + png)).headers.get('content-type')).toBe('image/png');
    expect(stream).toHaveBeenCalledWith(png);
    expect((await get('/pipelines/unconfigured/runs')).status).toBe(404);
    expect((await get('/image?key=runs/unconfigured/42/chromium/test.png')).status).toBe(400);
});

it('shares a single pinned review, revokes its images, and rotates the link on republish', async () => {
    const bytes = new Uint8Array([1,2,3]).buffer;
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
    const sha256 = Array.from(digest,b => b.toString(16).padStart(2,'0')).join('');
    const image = {engine:'chromium',name:'step.png',sha256,width:100,height:100};
    const review = {version:1,title:'Example review',targetBranch:'staging',targetCommit:'a'.repeat(40),
        candidateCommit:'b'.repeat(40),stories:[{id:'preview',title:'Preview',reason:'Show the result.',
            steps:[{id:'open',title:'Open',target:null,candidate:image,regions:[]}]}]};
    const prefix = 'runs/pcbjam/42/';
    const records = new Map([
        [prefix + 'meta.json',JSON.stringify({...pcbjam,commit:review.candidateCommit,storyReviewVersion:1})],
        [prefix + 'stories.json',JSON.stringify(review)],
    ]);
    vi.spyOn(S3.prototype,'getText').mockImplementation(async key =>
        records.has(key) ? {text:records.get(key)!,etag:'"current"'} : null);
    const put = vi.spyOn(S3.prototype,'put').mockImplementation(async (key,body,opts) => {
        expect(records.has(key) ? opts?.ifMatch : opts?.ifNoneMatch).toBe(records.has(key) ? '"current"' : '*');
        records.set(key,String(body));
        return {status:200,etag:'"current"'};
    });
    const getImage = vi.spyOn(S3.prototype,'getBytes').mockResolvedValue({bytes,etag:null});
    const session = await createSessionValue(env.SESSION_SECRET,env.ALLOWED_EMAILS,Date.now());
    const manager = '/api/pipelines/pcbjam/runs/42/stories/share';
    const change = (enabled:boolean, authenticated = true) => app.request(manager,{
        method:'PUT',headers:{'content-type':'application/json',cookie:authenticated ? SESSION_COOKIE + '=' + session : ''},
        body:JSON.stringify({enabled})},env);
    const get = (url:string) => app.request(url,{},env);
    expect((await change(true,false)).status).toBe(401);
    expect((await get(manager)).status).toBe(401);
    const {token} = await (await change(true)).json() as {token:string};
    expect(token).toMatch(/^[a-f0-9]{48}$/);
    expect(await (await change(true)).json()).toEqual({token});
    const shared = '/api/shared/pcbjam/42/' + token;
    const picture = shared + '/images/' + sha256;
    records.set(prefix+'stories.json',JSON.stringify({...review,title:'New private version'}));
    expect(await (await get(shared)).json()).toEqual({review});
    const res = await get(picture);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toContain('no-store');
    expect(getImage).toHaveBeenCalledWith(prefix + 'chromium/step.png');
    expect((await get(shared + '/images/' + '0'.repeat(64))).status).toBe(404);
    expect((await get(shared.replace('/42/','/43/'))).status).toBe(404);
    expect((await get(shared.replace('/pcbjam/','/closed-stack/'))).status).toBe(404);
    expect((await get('/api/pipelines/pcbjam/baselines')).status).toBe(401);
    expect((await get('/api/image?key=' + prefix + 'chromium/step.png')).status).toBe(401);
    getImage.mockResolvedValueOnce({bytes:new Uint8Array([9]).buffer,etag:null});
    expect((await get(picture)).status).toBe(404);
    put.mockResolvedValueOnce({status:412,etag:null});
    expect((await change(false)).status).toBe(409);
    expect((await get(shared)).status).toBe(200);
    expect(await (await change(false)).json()).toEqual({token:null});
    expect((await get(shared)).status).toBe(404);
    expect((await get(picture)).status).toBe(404);
    const again = await (await change(true)).json() as {token:string};
    expect(again.token).not.toBe(token);
    expect((await get(shared)).status).toBe(404);
});
