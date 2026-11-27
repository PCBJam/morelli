import { useState } from 'react';
import type { PointerEvent } from 'react';

export type CompareSide = { url: string; label: string };

/** The split moves over two full-width images, keeping their pixels aligned. */
export function ComparisonSlider({ start, end }: { start: CompareSide; end: CompareSide }) {
    const [split, setSplit] = useState(50);
    function move(event: PointerEvent<HTMLDivElement>) {
        const rect = event.currentTarget.getBoundingClientRect();
        setSplit(Math.max(0, Math.min(100, Math.round(100 * (event.clientX - rect.left) / rect.width))));
    }
    return <div className="space-y-2">
        <div className="flex justify-between gap-3 text-xs"><span>{start.label}</span><span>{end.label}</span></div>
        <div className="bg-checker relative cursor-ew-resize touch-pan-y select-none overflow-hidden rounded"
            onPointerDown={event => {
                if (event.button !== 0) return;
                event.currentTarget.setPointerCapture(event.pointerId);
                move(event);
            }}
            onPointerMove={event => { if (event.currentTarget.hasPointerCapture(event.pointerId)) move(event); }}>
            <img src={end.url} alt={end.label} draggable={false} className="block w-full" />
            <img src={start.url} alt={start.label} draggable={false} className="absolute left-0 top-0 block w-full"
                style={{ clipPath: `inset(0 ${100 - split}% 0 0)` }} />
            <div className="pointer-events-none absolute inset-y-0 w-0.5 bg-white shadow-[0_0_3px_black]" style={{ left: split + '%' }}>
                <span className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white bg-zinc-800 px-1.5 text-sm text-white" aria-hidden="true">↔</span>
            </div>
        </div>
        <input type="range" min={0} max={100} value={split} aria-label="Comparison divider"
            aria-valuetext={split + '% ' + start.label} onChange={event => setSplit(Number(event.target.value))} className="block w-full" />
    </div>;
}
