import { HTTPException } from 'hono/http-exception';
import { runMetaKey, runPrefix } from '../shared/keys';
import { parseRunMeta } from '../shared/schemas';
import { parseStoryReview } from '../shared/story-review';
import type { S3 } from './s3';

export async function loadStory(store: S3, pipeline: string, runId: string) {
    const marker = await store.getText(runMetaKey(pipeline, runId));
    if (!marker) throw new HTTPException(404, {message:'Run is incomplete or expired'});
    const meta = parseRunMeta(marker.text);
    if (meta.storyReviewVersion !== 1) throw new HTTPException(404, {message:'This run has no story review'});
    const doc = await store.getText(runPrefix(pipeline, runId) + 'stories.json');
    if (!doc) throw new HTTPException(409, {message:'Story evidence is missing'});
    const review = parseStoryReview(doc.text);
    if (review.candidateCommit !== meta.commit) throw new HTTPException(409, {message:'Story evidence belongs to another revision'});
    return {review, repo:meta.repo, prNumber:meta.prNumber};
}
