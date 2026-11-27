import { Hono } from 'hono';
import type { Context } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { runImageKey, runPrefix } from '../../shared/keys';
import { parseStoryReview } from '../../shared/story-review';
import type { StoryReview } from '../../shared/story-review';
import { randomHex } from '../auth';
import type { AppEnv } from '../env';
import { s3FromEnv } from '../s3';
import { loadStory } from '../story';

const recordKey = (pipeline: string, runId: string) => runPrefix(pipeline,runId) + 'share.json';
const validScope = (c: Context<AppEnv>, pipeline: string, runId: string) =>
    c.env.PIPELINES.includes(pipeline) && /^[0-9]{1,20}$/.test(runId);
const tokenPattern = /^[a-f0-9]{48}$/;
type ShareRecord = { token: string; review: StoryReview } | { token: null };

export const manageShares = new Hono<AppEnv>();
const managementPath = '/pipelines/:p/runs/:runId/stories/share';

manageShares.get(managementPath, async c => {
    const {p,runId} = c.req.param();
    c.header('Cache-Control','no-store');
    if (!validScope(c,p,runId)) return c.json({error:'Unknown run'},404);
    const record = await s3FromEnv(c.env).getText(recordKey(p,runId));
    return c.json({token:record ? (JSON.parse(record.text) as ShareRecord).token : null});
});

manageShares.put(managementPath, async c => {
    const {p,runId} = c.req.param();
    c.header('Cache-Control','no-store');
    if (!validScope(c,p,runId)) return c.json({error:'Unknown run'},404);
    const origin = c.req.header('Origin');
    if (origin && origin !== new URL(c.req.url).origin && origin !== c.env.PUBLIC_ORIGIN) return c.json({error:'Origin mismatch'},403);
    if (c.req.header('Content-Type')?.split(';')[0] !== 'application/json') return c.json({error:'Expected JSON'},415);
    const body = await c.req.json().catch(() => null);
    if (typeof body?.enabled !== 'boolean') return c.json({error:'Expected enabled to be a boolean'},400);
    const store = s3FromEnv(c.env);
    const key = recordKey(p,runId);
    const previous = await store.getText(key);
    const token = previous ? (JSON.parse(previous.text) as ShareRecord).token : null;
    if (!!token === body.enabled) return c.json({token});
    const next: ShareRecord = body.enabled
        ? {token:randomHex(24),review:(await loadStory(store,p,runId)).review}
        : {token:null};
    if (previous && !previous.etag) throw new Error('Share record has no ETag');
    const write = await store.put(key,JSON.stringify(next),{contentType:'application/json',
        ...(previous ? {ifMatch:previous.etag!} : {ifNoneMatch:'*'})});
    if (write.status === 412) return c.json({error:'Sharing was updated in another tab. Check the switch and try again.'},409);
    return c.json({token:next.token});
});

// Only these two GET routes bypass the session. The public API never accepts an object key.
export const publicShares = new Hono<AppEnv>();
publicShares.use('*', async (c,next) => {
    c.header('Cache-Control','private, no-store');
    c.header('Referrer-Policy','no-referrer');
    c.header('X-Robots-Tag','noindex, nofollow');
    c.header('X-Content-Type-Options','nosniff');
    await next();
});

async function sharedReview(c: Context<AppEnv>, p: string, runId: string, token: string) {
    const missing = () => new HTTPException(404,{message:'This public review is unavailable.'});
    if (!validScope(c,p,runId) || !tokenPattern.test(token)) throw missing();
    const record = await s3FromEnv(c.env).getText(recordKey(p,runId));
    if (!record) throw missing();
    const share = JSON.parse(record.text) as ShareRecord;
    if (share.token !== token) throw missing();
    return parseStoryReview(JSON.stringify(share.review));
}

publicShares.get('/:p/:runId/:token', async c => {
    const {p,runId,token} = c.req.param();
    return c.json({review:await sharedReview(c,p,runId,token)});
});
publicShares.get('/:p/:runId/:token/images/:sha', async c => {
    const {p,runId,token,sha} = c.req.param();
    if (!/^[a-f0-9]{64}$/.test(sha)) return c.json({error:'Unknown image'},404);
    const review = await sharedReview(c,p,runId,token);
    const image = review.stories.flatMap(story => story.steps).flatMap(step => [step.target,step.candidate])
        .find(img => img?.sha256 === sha);
    if (!image) return c.json({error:'Unknown image'},404);
    const asset = await s3FromEnv(c.env).getBytes(runImageKey(p,runId,image.engine,image.name));
    if (!asset) return c.json({error:'Shared screenshot is unavailable'},404);
    // A replaced run object must never expose different bytes through an old grant.
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256',asset.bytes));
    const hex = Array.from(digest,b => b.toString(16).padStart(2,'0')).join('');
    if (hex !== sha) return c.json({error:'Shared screenshot is unavailable'},404);
    return c.body(asset.bytes,200,{'Content-Type':'image/png'});
});
