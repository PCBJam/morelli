import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query';
import { BrowserRouter, Link, Navigate, NavLink, Outlet, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom';
import { ApiError, api } from './api';
import type { Me, PipelineInfo } from './api';
import { ThemeToggle } from './components/ThemeToggle';
import { StoryReviewPage } from './pages/StoryReviewPage';
import { LoginPage } from './pages/LoginPage';
import { RunsPage } from './pages/RunsPage';
import { RunComparePage } from './pages/RunComparePage';
import { BaselinesPage } from './pages/BaselinesPage';

const queryClient = new QueryClient({
    defaultOptions: {
        queries: {
            retry: (failureCount, error) => !(error instanceof ApiError && error.status < 500) && failureCount < 2,
            staleTime: 15_000,
        },
    },
});

function RequireAuth() {
    const location = useLocation();
    const me = useQuery({ queryKey: ['me'], queryFn: () => api<Me>('/auth/me') });
    if (me.isPending) return <p className="p-8 text-zinc-500 dark:text-zinc-400">Loading…</p>;
    if (me.isError) return <Navigate to="/login" state={{ returnTo: location.pathname + location.search }} replace />;
    return <Layout email={me.data.email} />;
}

function Layout({ email }: { email: string }) {
    const params = useParams();
    const location = useLocation();
    const navigate = useNavigate();
    const qc = useQueryClient();
    const pipelines = useQuery({
        queryKey: ['pipelines'],
        queryFn: () => api<{ pipelines: PipelineInfo[] }>('/pipelines'),
    });

    if (pipelines.isPending) return <p className="p-8">Loading pipelines…</p>;
    const options = pipelines.data?.pipelines ?? [];
    const first = options[0];
    if (!first) return <p className="p-8">Could not load the configured pipelines.</p>;
    const pipeline = params.pipeline ?? first.id;
    if (location.pathname === '/') {
        const resume = sessionStorage.getItem('morelli.reviewPath');
        if (resume && /^\/[a-z][a-z0-9-]*\/runs\/\d{1,20}\/stories(?:\?|$)/.test(resume)) {
            return <Navigate to={resume} replace />;
        }
        return <Navigate to={`/${first.id}/runs`} replace />;
    }

    const logout = async () => {
        await api('/auth/logout', { method: 'POST' });
        qc.clear();
        navigate('/login');
    };

    const tab = ({ isActive }: { isActive: boolean }) =>
        `rounded px-3 py-1.5 text-sm font-medium ${
            isActive
                ? 'bg-zinc-200 text-zinc-900 dark:bg-zinc-800 dark:text-zinc-100'
                : 'text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200'
        }`;

    return (
        <div className="min-h-screen">
            <header className="sticky top-0 z-10 flex items-center gap-4 border-b border-zinc-200 bg-zinc-50/95 px-4 py-2 backdrop-blur dark:border-zinc-800 dark:bg-zinc-950/95">
                <Link to="/" className="text-base font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
                    morelli
                </Link>
                <select
                    className="rounded border border-zinc-300 bg-white px-2 py-1 text-sm dark:border-zinc-700 dark:bg-zinc-900"
                    value={pipeline}
                    onChange={(e) => navigate(`/${e.target.value}/runs`)}
                    title="Pipeline"
                >
                    {options.map(({ id, baselineCount }) => (
                        <option key={id} value={id}>{id} · {baselineCount} baselines</option>
                    ))}
                </select>
                <nav className="flex gap-1">
                    <NavLink to={`/${pipeline}/runs`} className={tab}>
                        Runs
                    </NavLink>
                    <NavLink to={`/${pipeline}/baselines`} className={tab}>
                        Baselines
                    </NavLink>
                </nav>
                <div className="ml-auto flex items-center gap-3 text-sm text-zinc-500 dark:text-zinc-400">
                    <span>{email}</span>
                    <ThemeToggle />
                    <button
                        onClick={() => void logout()}
                        className="rounded border border-zinc-300 px-2 py-1 hover:bg-zinc-200 dark:border-zinc-700 dark:hover:bg-zinc-800"
                    >
                        Sign out
                    </button>
                </div>
            </header>
            <main className="mx-auto max-w-screen-2xl p-4">
                <Outlet />
            </main>
        </div>
    );
}

export function App() {
    return (
        <QueryClientProvider client={queryClient}>
            <BrowserRouter>
                <Routes>
                    <Route path="/shared/:pipeline/:runId/:token" element={<main className="mx-auto max-w-screen-2xl p-4"><StoryReviewPage /></main>} />
                    <Route path="/login" element={<LoginPage />} />
                    <Route element={<RequireAuth />}>
                        <Route index element={null} />
                        <Route path="/:pipeline/runs" element={<RunsPage />} />
                        <Route path="/:pipeline/runs/:runId/stories" element={<StoryReviewPage />} />
                        <Route path="/:pipeline/runs/:runId" element={<RunComparePage />} />
                        <Route path="/:pipeline/baselines" element={<BaselinesPage />} />
                        <Route path="*" element={<p className="text-zinc-500 dark:text-zinc-400">Not found.</p>} />
                    </Route>
                </Routes>
            </BrowserRouter>
        </QueryClientProvider>
    );
}
