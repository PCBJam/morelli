import { describe, expect, it } from 'vitest';
import { parseStoryReview, stepChange, storyChange } from '../shared/story-review';
import type { StoryReview } from '../shared/story-review';

function fixture(): StoryReview {
    const image = {name:'swatch.png',engine:'chromium',sha256:'a'.repeat(64),width:200,height:100};
    return {
        version:1, title:'Preview', targetBranch:'staging', targetCommit:'b'.repeat(40), candidateCommit:'c'.repeat(40),
        stories:[{id:'preview', title:'Preview a color', reason:'Identify the accent.',
            steps:[{id:'select',title:'Select Indigo',target:image,candidate:{...image},regions:[{
                id:'name',side:'candidate',box:[0,0,100,30],label:'Read the label',note:'Indigo is visible.',evidence:'Preview label test',
            }]}]}],
    };
}
describe('revision-pinned story evidence', () => {
    it('classifies paired and one-sided evidence', () => {
        const story = parseStoryReview(JSON.stringify(fixture())).stories[0]!;
        const step = story.steps[0]!;
        expect(stepChange(step)).toBe('Unchanged');
        step.candidate!.sha256 = 'd'.repeat(64);
        expect(storyChange(story)).toBe('Changed');
        expect(storyChange({...story,steps:[{...step,target:null}]})).toBe('Added');
        expect(storyChange({...story,steps:[{...step,candidate:null}]})).toBe('Removed');
    });
    it('rejects a highlight outside its image or attached to a missing side', () => {
        const review = fixture();
        const step = review.stories[0]!.steps[0]!;
        step.regions[0]!.box = [190,0,11,10];
        expect(() => parseStoryReview(JSON.stringify(review))).toThrow('rectangle bounds');
        step.candidate = null;
        expect(() => parseStoryReview(JSON.stringify(review))).toThrow('rectangle');
    });
    it('requires stable, unique step IDs and immutable image references', () => {
        const review = fixture();
        const steps = review.stories[0]!.steps;
        steps.push(steps[0]!);
        expect(() => parseStoryReview(JSON.stringify(review))).toThrow('duplicate ID');
        steps.pop();
        steps[0]!.target!.sha256 = 'latest';
        expect(() => parseStoryReview(JSON.stringify(review))).toThrow('image metadata');
    });
});
