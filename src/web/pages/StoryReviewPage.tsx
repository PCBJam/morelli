import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { stepChange, storyChange } from '../../shared/story-review';
import type { StoryReview } from '../../shared/story-review';
import { StoryStepEvidence } from '../components/StoryStepEvidence';
import { ReviewSharing } from '../components/ReviewSharing';
import './story-review.css';

type ReviewResponse = { review: StoryReview; repo?: string; prNumber?: number };

function sectionId(story: string, step?: string) {
    return step ? 'story.' + story + '.' + step : 'story.' + story;
}

export function StoryReviewPage() {
    const { pipeline = '', runId = '', token } = useParams();
    const publicPath = token ? `/shared/${pipeline}/${runId}/${token}` : undefined;
    const [params, setParams] = useSearchParams();
    const result = useQuery({queryKey:['story-review',pipeline,runId,token ?? 'private'],
        queryFn:() => api<ReviewResponse>(publicPath ?? `/pipelines/${pipeline}/runs/${runId}/stories`)});
    const storyId = params.get('story');
    const stepId = params.get('step');
    useEffect(() => { if (!token) sessionStorage.removeItem('morelli.reviewPath'); }, [token]);
    // Existing PR links should land on the referenced step within the continuous review.
    useEffect(() => {
        if (!storyId || !result.isSuccess) return;
        const target = stepId && document.getElementById(sectionId(storyId, stepId));
        (target || document.getElementById(sectionId(storyId)))?.scrollIntoView({block:'start'});
    }, [pipeline, runId, storyId, stepId, result.isSuccess]);

    if (result.isPending) return <p>Loading story evidence…</p>;
    if (result.isError) return <p role="alert">{result.error.message}</p>;
    const { review, repo, prNumber } = result.data;
    const linkedStory = review.stories.find(story => story.id === storyId);
    const linkedStep = linkedStory?.steps.find(step => step.id === stepId);
    // A direct link to an unchanged step deliberately opens the full context.
    const hideUnchanged = params.get('unchanged') !== 'show' && !(linkedStep && stepChange(linkedStep) === 'Unchanged');
    const stories = review.stories.filter(story => !hideUnchanged || storyChange(story) !== 'Unchanged');
    const storyLink = (story: string, step?: string) => {
        const next = new URLSearchParams({story});
        if (step) next.set('step',step);
        if (!hideUnchanged) next.set('unchanged','show');
        return '?' + next.toString();
    };
    function toggleUnchanged(hide: boolean) {
        const next = new URLSearchParams(params);
        if (hide) {
            next.delete('unchanged');
            if (linkedStep && stepChange(linkedStep) === 'Unchanged') next.delete('step');
            if (linkedStory && storyChange(linkedStory) === 'Unchanged') next.delete('story');
        } else next.set('unchanged','show');
        setParams(next, {replace:true, preventScrollReset:true});
    }
    const pr = repo && prNumber ? `https://github.com/${repo}/pull/${prNumber}` : null;
    return <article className="sr-review">
        <header className="sr-head">
            {!token && <div className="sr-links"><Link to={`/${pipeline}/runs`}>← Runs</Link>
                {pr && <a href={pr}>PR #{prNumber} ↗</a>}
                <Link to={`/${pipeline}/runs/${runId}`}>Screenshot grid</Link></div>}
            <h1>{review.title}</h1>
            <p>{review.targetBranch} <code>{review.targetCommit.slice(0,7)}</code> → merge candidate <code>{review.candidateCommit.slice(0,7)}</code></p>
        </header>
        <div className="sr-layout">
            <aside className="sr-stories">
                <div className="sr-controls">
                    <label className="sr-toggle"><input role="switch" type="checkbox" checked={hideUnchanged}
                        onChange={event => toggleUnchanged(event.target.checked)}/>Hide unchanged</label>
                    {!token && <ReviewSharing key={pipeline + '/' + runId} pipeline={pipeline} runId={runId}/>}
                </div>
                <nav aria-label="Stories">
                <h2>Stories <span>{stories.length}</span></h2>
                {stories.map(story => <Link key={story.id} to={storyLink(story.id)}
                    onClick={() => document.getElementById(sectionId(story.id))?.scrollIntoView()}
                    aria-current={storyId === story.id ? 'location' : undefined}>
                    <strong>{story.title}</strong><small>{storyChange(story)} · {story.steps.length} {story.steps.length === 1 ? 'step' : 'steps'}</small>
                </Link>)}
                </nav>
            </aside>
            <div className="sr-stream">{!stories.length && <p>All steps are unchanged. Turn off Hide unchanged to see the full review.</p>}{stories.map(story =>
                <section className="sr-story" id={sectionId(story.id)} key={sectionId(pipeline,runId) + '.' + story.id}
                    aria-label={story.title}>
                    <header className="sr-story-head"><h2>{story.title}</h2><p>{story.reason}</p></header>
                    <ol className="sr-timeline">{story.steps.map((step,index) => {
                        const status = stepChange(step);
                        if (hideUnchanged && status === 'Unchanged') return null;
                        return <li className="sr-step" key={step.id} id={sectionId(story.id, step.id)}>
                            <span className="sr-position" aria-label={'Step ' + (index + 1)}>{index + 1}</span>
                            <div className="sr-step-heading"><h3><Link to={storyLink(story.id, step.id)}>{step.title}</Link></h3>
                                <span className="sr-status" data-status={status}>{status}</span></div>
                            <StoryStepEvidence step={step} pipeline={pipeline} runId={runId} targetBranch={review.targetBranch} publicApi={publicPath && '/api' + publicPath}/>
                        </li>;
                    })}</ol>
                </section>
            )}</div>
        </div>
    </article>;
}
