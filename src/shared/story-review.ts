/** Annotated, revision-pinned evidence stored next to a completed run's meta.json. */
export type StoryImage = { name: string; engine: string; sha256: string; width: number; height: number };
export type StoryRegion = {
    id: string; side: 'target' | 'candidate'; box: [number, number, number, number];
    label: string; note: string; evidence: string;
};
export type StoryStep = {
    id: string; title: string; target: StoryImage | null; candidate: StoryImage | null;
    regions: StoryRegion[];
};
export type Story = { id: string; title: string; reason: string; steps: StoryStep[] };
export type StoryReview = {
    version: 1; title: string; targetBranch: string; targetCommit: string; candidateCommit: string;
    stories: Story[];
};

export function stepChange(step: StoryStep) {
    if (!step.target) return 'Added';
    if (!step.candidate) return 'Removed';
    return step.target.sha256 === step.candidate.sha256 ? 'Unchanged' : 'Changed';
}

export function storyChange(story: Story) {
    if (story.steps.every(step => !step.target)) return 'Added';
    if (story.steps.every(step => !step.candidate)) return 'Removed';
    return story.steps.some(step => stepChange(step) !== 'Unchanged') ? 'Changed' : 'Unchanged';
}

function need(ok: unknown, field: string): asserts ok {
    if (!ok) throw new Error('Invalid story review: ' + field);
}
function hasText(value: unknown): boolean {
    return typeof value === 'string' && value.trim().length > 0;
}
function uniqueIds(items: { id: string }[]) {
    need(items.every(i => i && typeof i.id === 'string' && /^[a-z0-9][a-z0-9-]*$/.test(i.id)), 'ID');
    need(new Set(items.map(i => i.id)).size === items.length, 'duplicate ID');
}

export function parseStoryReview(text: string): StoryReview {
    const r: StoryReview = JSON.parse(text);
    need(r?.version === 1 && hasText(r.title) && hasText(r.targetBranch), 'header');
    for (const commit of [r.targetCommit, r.candidateCommit]) need(typeof commit === 'string' && /^[a-f0-9]{40}$/.test(commit), 'revision');
    need(Array.isArray(r.stories) && r.stories.length, 'stories');
    uniqueIds(r.stories);
    for (const story of r.stories) {
        need(hasText(story.title) && hasText(story.reason) && Array.isArray(story.steps) && story.steps.length, 'story');
        uniqueIds(story.steps);
        for (const step of story.steps) {
            need(hasText(step.title) && (step.target || step.candidate) && Array.isArray(step.regions), 'step');
            for (const img of [step.target, step.candidate]) {
                if (img === null) continue;
                need(img && typeof img.engine === 'string' && typeof img.name === 'string' && /^[a-z][a-z0-9-]*$/.test(img.engine) && /^[A-Za-z0-9][A-Za-z0-9._-]*\.png$/.test(img.name), 'image path');
                need(typeof img.sha256 === 'string' && /^[a-f0-9]{64}$/.test(img.sha256) && [img.width,img.height].every(n => Number.isSafeInteger(n) && n > 0), 'image metadata');
            }
            uniqueIds(step.regions);
            for (const region of step.regions) {
                need(region.side === 'target' || region.side === 'candidate', 'image side');
                const img = step[region.side];
                need(img && Array.isArray(region.box) && region.box.length === 4 && region.box.every(Number.isSafeInteger), 'rectangle');
                const [x,y,w,h] = region.box;
                need(x >= 0 && y >= 0 && w > 0 && h > 0 && x+w <= img.width && y+h <= img.height, 'rectangle bounds');
                need(hasText(region.label) && hasText(region.note) && hasText(region.evidence), 'callout text');
            }
        }
    }
    return r;
}
