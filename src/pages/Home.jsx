import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { ErrorNotice, Loading, StatusBadge, formatDate, plural } from '../components/ui.jsx';

function ShieldIcon() {
  return <svg viewBox="0 0 24 24" fill="none" className="size-5" aria-hidden="true"><path d="M12 3 19 6v5c0 4.6-2.9 8.1-7 10-4.1-1.9-7-5.4-7-10V6l7-3Z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round"/><path d="m9 12 2 2 4-4" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"/></svg>;
}

export default function Home() {
  const [elections, setElections] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      const data = await api.listElections();
      setElections(data.elections);
    } catch (err) {
      setError(err.message);
    }
  }, []);

  useEffect(() => {
    document.title = 'Elections · BlockEVM';
    load();
  }, [load]);

  const openCount = elections?.filter((e) => e.status === 'open').length ?? 0;
  const voteCount = elections?.reduce((total, e) => total + e.voteCount, 0) ?? 0;

  return (
    <div>
      <section className="relative overflow-hidden rounded-3xl bg-[#17264c] px-6 py-9 text-white shadow-lg shadow-slate-900/10 sm:px-10 sm:py-12">
        <div className="pointer-events-none absolute -right-16 -top-24 size-80 rounded-full border border-white/10" />
        <div className="pointer-events-none absolute -right-2 -top-10 size-52 rounded-full border border-white/10" />
        <div className="relative max-w-2xl">
          <span className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-xs font-semibold tracking-wide text-blue-100">
            <span className="size-1.5 rounded-full bg-emerald-400" /> SIMPLE · TRANSPARENT · VERIFIABLE
          </span>
          <h1 className="display mt-5 text-4xl sm:text-5xl">Make your voice <span className="text-blue-300">count.</span></h1>
          <p className="mt-4 max-w-xl text-base leading-relaxed text-blue-100 sm:text-lg">Take part in an election using a one-time voting pass. Every submitted vote is recorded in a ledger that anyone can verify.</p>
          <a href="#available-elections" className="mt-7 inline-flex items-center gap-2 rounded-xl bg-white px-5 py-3 text-sm font-bold text-[#17264c] shadow-sm transition hover:bg-blue-50">Explore elections <span aria-hidden="true">↓</span></a>
        </div>
      </section>

      <section className="mt-8 grid gap-3 sm:grid-cols-3" aria-label="Voting platform overview">
        <div className="rounded-2xl border border-rule bg-sheet p-4"><p className="text-sm text-ink-soft">Available elections</p><p className="mt-1 text-2xl font-extrabold tracking-tight">{elections === null ? '—' : elections.length}</p></div>
        <div className="rounded-2xl border border-rule bg-sheet p-4"><p className="text-sm text-ink-soft">Currently open</p><p className="mt-1 text-2xl font-extrabold tracking-tight">{elections === null ? '—' : openCount}</p></div>
        <div className="rounded-2xl border border-rule bg-sheet p-4"><p className="text-sm text-ink-soft">Votes recorded</p><p className="mt-1 text-2xl font-extrabold tracking-tight">{elections === null ? '—' : voteCount}</p></div>
      </section>

      <section id="available-elections" className="mt-12 scroll-mt-28">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div><p className="text-xs font-bold uppercase tracking-[0.16em] text-accent">Get involved</p><h2 className="display mt-1 text-3xl">Available elections</h2><p className="mt-2 text-ink-soft">Choose an election to view candidates and cast your vote.</p></div>
          <Link to="/admin" className="text-sm font-semibold text-accent hover:underline">Administrator access →</Link>
        </div>

        <div className="mt-6">
          {error && <ErrorNotice message={error} onRetry={load} />}
          {!error && elections === null && <div className="rounded-2xl border border-rule bg-sheet"><Loading>Loading elections…</Loading></div>}

          {elections?.length === 0 && (
            <div className="rounded-2xl border border-dashed border-rule bg-sheet px-6 py-12 text-center">
              <span className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-paper text-ink-soft"><ShieldIcon /></span>
              <h3 className="mt-4 text-lg font-bold">No elections have been created yet</h3>
              <p className="mx-auto mt-2 max-w-md text-sm text-ink-soft">An administrator can set up an election, add candidates, and generate voting passes from the admin area.</p>
              <Link to="/admin" className="mt-5 inline-flex rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-accent-dark">Go to admin</Link>
            </div>
          )}

          {elections?.length > 0 && (
            <ul className="grid gap-4 md:grid-cols-2">
              {elections.map((e) => (
                <li key={e.id}>
                  <Link to={`/elections/${e.id}`} className="group flex h-full flex-col rounded-2xl border border-rule bg-sheet p-5 shadow-sm transition duration-200 hover:-translate-y-0.5 hover:border-accent/40 hover:shadow-md">
                    <div className="flex items-start justify-between gap-3"><span className="flex size-10 items-center justify-center rounded-xl bg-accent/10 text-accent"><ShieldIcon /></span><StatusBadge status={e.status} /></div>
                    <h3 className="display mt-5 text-xl transition group-hover:text-accent">{e.title}</h3>
                    {e.description && <p className="mt-2 line-clamp-2 text-sm leading-relaxed text-ink-soft">{e.description}</p>}
                    <div className="mt-auto flex flex-wrap items-center justify-between gap-3 border-t border-rule pt-4 mt-5 text-sm">
                      <span className="font-semibold">{plural(e.voteCount, 'vote')} recorded</span>
                      <span className="text-xs text-ink-soft">Created {formatDate(e.createdAt)}</span>
                    </div>
                    <span className="mt-4 inline-flex items-center gap-1 text-sm font-bold text-accent">View election <span aria-hidden="true" className="transition-transform group-hover:translate-x-1">→</span></span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <div className="mt-10 flex items-start gap-3 rounded-2xl border border-blue-100 bg-blue-50/70 p-4 text-sm text-blue-950">
        <span className="mt-0.5 text-blue-700"><ShieldIcon /></span>
        <p><span className="font-bold">How verification works:</span> votes are added to a sequence of linked records. If a past record is changed, its integrity check will fail. This is an educational, centralized blockchain-style ledger.</p>
      </div>
    </div>
  );
}
