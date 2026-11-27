import { useEffect, useState } from 'react';
import type { StoryImage, StoryStep } from '../../shared/story-review';
import { runImageKey } from '../../shared/keys';
import { imageUrl } from '../api';
import { ComparisonSlider } from './ComparisonSlider';
import { computeDiff, revokeDiff } from '../diff/diff-client';
import type { DiffResult } from '../diff/diff-client';

type Mode = 'Side by side' | 'Slider' | 'Diff' | 'Heatmap';
type Side = 'target' | 'candidate';
const modes: Mode[] = ['Side by side', 'Slider', 'Diff', 'Heatmap'];

function PixelComparison({ before, after, pairKey, mode }: {
    before: string; after: string; pairKey?: string; mode: 'Diff' | 'Heatmap';
}) {
    const [result, setResult] = useState<DiffResult | 'error'>();
    const [attempt, setAttempt] = useState(0);
    useEffect(() => {
        let disposed = false;
        let retained: DiffResult | undefined;
        computeDiff(before, after, pairKey).then(diff => {
            if (disposed) return revokeDiff(diff);
            retained = diff;
            setResult(diff);
        }).catch(() => { if (!disposed) setResult('error'); });
        return () => {
            disposed = true;
            if (retained) revokeDiff(retained);
        };
    }, [before, after, pairKey, attempt]);

    if (result === 'error') return <p role="alert">Could not compare these screenshots. <button className="underline" onClick={() => {
        setResult(undefined);
        setAttempt(attempt + 1);
    }}>Retry</button></p>;
    if (!result) return <p role="status">Comparing screenshot pixels…</p>;
    if (!result.dimsMatch) return <p>The image dimensions differ. Use Side by side to inspect both captures.</p>;
    const heatmap = mode === 'Heatmap';
    const src = heatmap ? result.heatmapUrl : result.boxesUrl ?? after;
    const legend = heatmap ? 'Red pixels changed.' : result.boxes.length ? 'Red outlines mark changed regions on the merge candidate.' :
        result.diffPixels ? 'Changes are too small to outline.' : 'The pixel comparison found no changes.';
    return <figure>
        <figcaption className="sr-legend">{legend} <span>{result.diffPixels.toLocaleString()} pixels · {(result.changedRatio * 100).toFixed(2)}%</span></figcaption>
        {src && <img className="sr-output" src={src} alt={heatmap ? 'Pixel difference heatmap' : 'Merge candidate with changed regions outlined'} />}
    </figure>;
}

export function StoryStepEvidence({ step, pipeline, runId, targetBranch, publicApi }: {
    step: StoryStep; pipeline: string; runId: string; targetBranch: string; publicApi?: string;
}) {
    const [mode, setMode] = useState<Mode>('Side by side');
    const [active, setActive] = useState<string>();
    const [highlights, setHighlights] = useState(true);
    const { target, candidate } = step;
    const paired = !!target && !!candidate;
    const aligned = paired && target.width === candidate.width && target.height === candidate.height;
    const url = (img: StoryImage) => publicApi ? publicApi + '/images/' + img.sha256 : imageUrl(runImageKey(pipeline, runId, img.engine, img.name));
    const label = (side: Side) => side === 'target' ? 'Before · ' + targetBranch : 'After · Merge candidate';

    function capture(side: Side, img: StoryImage) {
        return <figure>
            <figcaption className="sr-caption"><strong>{label(side)}</strong>
                <a href={url(img)} target="_blank" rel="noreferrer" aria-label={'Full size: ' + label(side) + ' · ' + step.title}>Full size ↗</a>
            </figcaption>
            <div className="sr-image">
                <img loading="lazy" src={url(img)} width={img.width} height={img.height} alt={step.title + ' · ' + label(side)} />
                {highlights && step.regions.map((region, index) => {
                    if (region.side !== side) return null;
                    const [x,y,w,h] = region.box;
                    return <button key={region.id} className="sr-region" aria-label={`Highlight ${index + 1}: ${region.label}`}
                        aria-pressed={active === region.id} onClick={() => setActive(region.id)}
                        style={{left: x/img.width*100+'%', top:y/img.height*100+'%', width:w/img.width*100+'%', height:h/img.height*100+'%'}}>
                        <span>{index+1}</span>
                    </button>;
                })}
            </div>
        </figure>;
    }

    return <div className="sr-evidence">
        {(paired || step.regions.length > 0) && <div className="sr-viewbar">
            {paired && <div className="sr-switch" role="group" aria-label={'Comparison view for ' + step.title}>
                {modes.map(value => <button key={value} disabled={value !== 'Side by side' && !aligned}
                    aria-pressed={mode === value} onClick={() => setMode(value)}>{value}</button>)}
            </div>}
            {step.regions.length > 0 && mode === 'Side by side' && <button className="sr-highlights" aria-pressed={highlights}
                onClick={() => setHighlights(!highlights)}>{highlights ? 'Hide highlights' : 'Show highlights'}</button>}
        </div>}
        {paired && !aligned && <p className="sr-legend">Image size changed from {target.width} × {target.height} to {candidate.width} × {candidate.height}. Compare the original captures below.</p>}
        <div className="sr-frame">
            {mode === 'Side by side' && <div className={paired ? 'sr-pair' : 'sr-single'}>
                {target && capture('target', target)}
                {candidate && capture('candidate', candidate)}
            </div>}
            {mode === 'Slider' && paired && <ComparisonSlider start={{url:url(target),label:label('target')}} end={{url:url(candidate),label:label('candidate')}} />}
            {(mode === 'Diff' || mode === 'Heatmap') && paired && <PixelComparison
                before={url(target)} after={url(candidate)} pairKey={publicApi ? undefined : target.sha256 + ':' + candidate.sha256} mode={mode} />}
        </div>
        {step.regions.length > 0 && <ol className="sr-notes">
            {step.regions.map((region, index) => <li key={region.id}>
                <button aria-pressed={active === region.id} onClick={() => {
                    setMode('Side by side'); setHighlights(true); setActive(region.id);
                }}>
                    <span className="sr-number">{index+1}</span><span><strong>{region.label}</strong>
                        <span className="sr-note-text">{region.note}</span><small>{region.evidence}</small>
                    </span>
                </button>
            </li>)}
        </ol>}
    </div>;
}
