import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api';

export function ReviewSharing({pipeline,runId}: {pipeline:string; runId:string}) {
    const path = `/pipelines/${pipeline}/runs/${runId}/stories/share`;
    const key = ['review-sharing',pipeline,runId];
    const client = useQueryClient();
    const [copyStatus,setCopyStatus] = useState('');
    const state = useQuery({queryKey:key,queryFn:() => api<{token:string|null}>(path)});
    const update = useMutation({
        mutationFn:(enabled:boolean) => api<{token:string|null}>(path,{method:'PUT',
            headers:{'Content-Type':'application/json'},body:JSON.stringify({enabled})}),
        onSuccess: data => { client.setQueryData(key,data); setCopyStatus(''); },
        onError: () => { void state.refetch(); },
    });
    const token = state.data?.token;
    const link = token ? window.location.origin + `/shared/${pipeline}/${runId}/${token}` : '';
    return <div className="sr-share">
        <label className="sr-toggle"><input role="switch" type="checkbox" checked={!!token}
            disabled={!state.data || update.isPending} onChange={event => update.mutate(event.target.checked)}/>Public review</label>
        {link && <div className="sr-share-link">
            <a href={link} target="_blank" rel="noreferrer">Open public page ↗</a>
            <button onClick={async () => {
                try { await navigator.clipboard.writeText(link); setCopyStatus('Link copied'); }
                catch { setCopyStatus('Select the link to copy it.'); }
            }}>Copy link</button>
            <input aria-label="Public review link" readOnly value={link} onFocus={e => e.currentTarget.select()}/>
            {copyStatus && <span role="status">{copyStatus}</span>}
        </div>}
        {state.isError && <p role="alert">Sharing status unavailable. <button onClick={() => void state.refetch()}>Retry</button></p>}
        {update.isError && <p role="alert">{update.error.message}</p>}
    </div>;
}
