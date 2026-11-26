import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api.js';
import {
  CANDIDATE_COLORS,
  CopyButton,
  ErrorNotice,
  Hash,
  Loading,
  StatusBadge,
  formatDate,
  plural,
} from '../components/ui.jsx';
import LedgerExplorer from '../components/LedgerExplorer.jsx';

const POLL_MS = 5000;
const MAX_BLOCKS_SHOWN = 240; // per candidate; keeps very large elections fast

// ---------- results: one small block per vote, the ledger drawn to scale ----------

function VoteBlocks({ votes, color }) {
  if (votes === 0) return <p className="text-sm text-ink-soft">No votes yet</p>;
  const shown = Math.min(votes, MAX_BLOCKS_SHOWN);
  return (
    <div className="flex flex-wrap gap-[3px]" aria-hidden="true">
      {Array.from({ length: shown }, (_, i) => (
        <span key={i} className="size-3.5" style={{ background: color }} />
      ))}
      {votes > shown && <span className="self-center pl-1 text-sm text-ink-soft">+{votes - shown} more</span>}
    </div>
  );
}

function Results({ election, results, verification, headHash }) {
  const closed = election.status === 'closed';
  return (
    <section aria-labelledby="results-heading">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <h2 id="results-heading" className="display text-2xl">
          {closed ? 'Final results' : 'Live results'}
        </h2>
        <p className="text-ink-soft">{plural(results.total, 'vote')} counted from the vote ledger</p>
      </div>

      <ul className="mt-5 divide-y divide-rule rounded-2xl border border-rule bg-sheet px-4">
        {results.results.map((r, i) => {
          const pct = results.total > 0 ? Math.round((r.votes / results.total) * 100) : 0;
          return (
            <li key={r.id} className="py-4">
              <div className="mb-2 flex items-baseline justify-between gap-4">
                <span className="text-lg font-semibold">{r.name}</span>
                <span className="shrink-0">
                  <span className="font-semibold">{plural(r.votes, 'vote')}</span>
                  <span className="ml-2 text-ink-soft">{pct}%</span>
                </span>
              </div>
              <VoteBlocks votes={r.votes} color={CANDIDATE_COLORS[i % CANDIDATE_COLORS.length]} />
            </li>
          );
        })}
      </ul>

      {verification.valid ? (
        <p className="mt-5 font-semibold text-valid">
          <span aria-hidden="true">✓ </span>Ledger integrity verified, {plural(verification.length, 'record')} checked
        </p>
      ) : (
        <div role="alert" className="mt-5 rounded-xl border border-red-200 bg-red-50 p-4">
          <p className="font-semibold text-broken">
            Ledger verification failed at record {verification.brokenIndex}
          </p>
          <p className="mt-1">
            {verification.reason}. These results count only the verified records before it.
          </p>
        </div>
      )}
      <p className="mt-1 text-sm text-ink-soft">
        {closed ? 'Voting has ended.' : 'Updates automatically every 5 seconds.'} Ledger integrity is checked on every refresh.
      </p>

      {headHash && (
        <div className="mt-6">
          <p className="font-semibold">Latest record hash</p>
          <div className="mt-1 flex flex-wrap items-start gap-3">
            <Hash value={headHash} className="min-w-0 flex-1" />
            <CopyButton text={headHash} label="Copy hash" />
          </div>
        </div>
      )}
    </section>
  );
}

// ---------- voting ----------

function Receipt({ election, receipt, onAnother, closed }) {
  const heading = useRef(null);
  useEffect(() => heading.current?.focus(), []);
  const text = [
    `Election: ${election.title}`,
    `Ledger record: #${receipt.blockIndex}`,
    `Hash: ${receipt.hash}`,
    `Recorded: ${receipt.timestamp}`,
  ].join('\n');

  return (
    <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-5 shadow-sm">
      <h2 ref={heading} tabIndex={-1} className="display text-2xl outline-none">
        Your vote has been recorded
      </h2>
      <p className="mt-3 text-ink-soft">Your vote was added as ledger record</p>
      <p className="display text-5xl">#{receipt.blockIndex}</p>
      <dl className="mt-4 space-y-3">
        <div>
          <dt className="font-semibold">Record hash</dt>
          <dd>
            <Hash value={receipt.hash} />
          </dd>
        </div>
        <div>
          <dt className="font-semibold">Recorded</dt>
          <dd>{formatDate(receipt.timestamp)}</dd>
        </div>
      </dl>
      <p className="mt-4 text-sm text-ink-soft">
        Keep this receipt. The record number and hash help you locate your vote in the ledger. The ledger contains the selected candidate, but not your original voting pass.
      </p>
      <div className="mt-4 flex flex-wrap gap-3">
        <CopyButton text={text} label="Copy receipt" />
        {!closed && (
          <button
            type="button"
            onClick={onAnother}
            className="rounded-xl border border-rule bg-white px-3.5 py-2 text-sm font-semibold transition hover:bg-paper"
          >
            Use another voting pass
          </button>
        )}
      </div>
    </div>
  );
}

function VoteForm({ election, onVoted, onClosedError }) {
  const [code, setCode] = useState('');
  const [candidateId, setCandidateId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(e) {
    e.preventDefault();

    if (busy) return;

    setBusy(true);
    setError('');

    try {
      const { receipt } = await api.castVote(
        election.id,
        code.trim(),
        candidateId
      );

      setCode('');
      setCandidateId('');
      onVoted(receipt);
    } catch (err) {
      setError(err.message);

      if (err.status === 409) onClosedError();
    } finally {
      setBusy(false);
    }
  }

  const ready = code.trim().length > 0 && candidateId !== '' && !busy;

  return (
    <form onSubmit={submit} className="rounded-2xl border border-rule bg-sheet p-5 shadow-sm sm:p-6">
      <div className="flex items-center gap-3"><span className="flex size-10 items-center justify-center rounded-xl bg-accent/10 text-accent"><svg viewBox="0 0 24 24" fill="none" className="size-5"><path d="M5 4h14v16H5zM8 8h8M8 12h8M8 16h5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" /></svg></span><div><h2 className="display text-2xl">Cast your vote</h2><p className="text-sm text-ink-soft">Select your candidate and cast your vote.</p></div></div>

      <label htmlFor="voting-pass" className="mt-5 block font-semibold">
        Voting pass
      </label>
      <input
        id="voting-pass"
        value={code}
        onChange={(e) => setCode(e.target.value)}
        autoComplete="off"
        autoCapitalize="characters"
        spellCheck={false}
        maxLength={64}
        placeholder="e.g. FSDF-XHYP"
        className="mt-1 w-full rounded-xl border border-rule bg-paper px-4 py-3 font-mono text-lg tracking-wide uppercase outline-none transition placeholder:font-sans placeholder:text-sm placeholder:normal-case placeholder:tracking-normal focus:border-accent focus:bg-white focus:ring-4 focus:ring-accent/10"
      />
      <p className="mt-1.5 text-xs text-ink-soft">Enter the one-time pass provided by your election administrator. Each pass can be used once.</p>

      <fieldset className="mt-5">
        <legend className="font-semibold">Choose a candidate</legend>
        <div className="mt-3 grid gap-2">
          {election.candidates.map((c, i) => (
            <label
              key={c.id}
              className="flex cursor-pointer items-center gap-3 rounded-xl border border-rule bg-white px-4 py-3 transition hover:border-accent/50 has-checked:border-accent has-checked:bg-accent/5 has-checked:ring-2 has-checked:ring-accent/10"
            >
              <input
                type="radio"
                name="candidate"
                value={c.id}
                checked={candidateId === c.id}
                onChange={() => setCandidateId(c.id)}
                className="size-4 accent-accent"
              />
              <span
                aria-hidden="true"
                className="size-3.5 shrink-0"
                style={{ background: CANDIDATE_COLORS[i % CANDIDATE_COLORS.length] }}
              />
              <span className="font-semibold">{c.name}</span>
            </label>
          ))}
        </div>
      </fieldset>

      {error && (
        <p role="alert" className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3 font-semibold text-broken">
          {error}
        </p>
      )}

      <div className="mt-5">
        <button
          type="submit"
          disabled={!ready}
          className="w-full rounded-xl bg-accent px-4 py-3 font-semibold text-white shadow-sm transition hover:bg-accent-dark disabled:cursor-not-allowed disabled:opacity-50"
        >
          {busy ? 'Recording vote…' : 'Cast your vote'}
        </button>
      </div>
      <p className="mt-4 text-xs leading-relaxed text-ink-soft">Privacy note: your voting pass is not stored in the ledger. The server can see your pass and candidate choice when your vote is submitted.</p>
    </form>
  );
}

// ---------- page ----------

function ElectionView({ id }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [notFound, setNotFound] = useState(false);
  const [stale, setStale] = useState(false);
  const [receipt, setReceipt] = useState(null);
  const latest = useRef(0);

  const load = useCallback(
    async ({ silent = false } = {}) => {
      const mine = ++latest.current; // ignore responses that a newer request has overtaken
      try {
        const d = await api.getElection(id);
        if (mine !== latest.current) return;
        setData(d);
        setError('');
        setStale(false);
      } catch (err) {
        if (mine !== latest.current) return;
        if (err.status === 404) setNotFound(true);
        else if (silent) setStale(true);
        else setError(err.message);
      }
    },
    [id]
  );

  useEffect(() => {
    load();
    const timer = setInterval(() => {
      if (!document.hidden) load({ silent: true });
    }, POLL_MS);
    return () => {
      clearInterval(timer);
      latest.current += 1; // drop anything still in flight
    };
  }, [load]);

  useEffect(() => {
    if (data?.election) document.title = `${data.election.title} · BlockEVM`;
  }, [data?.election]);

  if (notFound) {
    return (
      <div>
        <h1 className="display text-3xl">Election not found</h1>
        <p className="mt-3 text-ink-soft">It may have been deleted, or the link may be mistyped.</p>
        <Link to="/" className="mt-5 inline-block font-semibold text-accent underline underline-offset-4">
          Back to elections
        </Link>
      </div>
    );
  }
  if (error && !data) return <ErrorNotice message={error} onRetry={() => load()} />;
  if (!data) return <Loading>Loading election…</Loading>;

  const { election, results, verification, headHash } = data;
  const closed = election.status === 'closed';

  return (
    <div>
      <Link to="/" className="inline-flex items-center gap-2 text-sm font-semibold text-accent hover:underline">
        Back to elections
      </Link>

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <h1 className="display text-4xl sm:text-5xl">{election.title}</h1>
        <StatusBadge status={election.status} />
      </div>
      {election.description && <p className="mt-3 max-w-prose text-lg text-ink-soft">{election.description}</p>}
      <p className="mt-2 text-sm text-ink-soft">Created {formatDate(election.createdAt)}</p>

      {stale && (
        <p role="status" className="mt-4 text-sm font-semibold text-broken">
          Connection lost. Showing the last results received; retrying.
        </p>
      )}

      <div className="mt-8 grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(19rem,0.78fr)]">
        <div className="xl:col-start-2 xl:row-start-1">
          {receipt ? (
            <Receipt
              election={election}
              receipt={receipt}
              closed={closed}
              onAnother={() => setReceipt(null)}
            />
          ) : closed ? (
            <div className="rounded-2xl border border-rule bg-sheet p-5 shadow-sm">
              <h2 className="display text-2xl">Voting has ended</h2>
              <p className="mt-2 text-ink-soft">
                This election is closed and no more votes are accepted. A final ledger record marks the election as closed.
              </p>
            </div>
          ) : (
            <VoteForm
              election={election}
              onVoted={(r) => {
                setReceipt(r);
                load({ silent: true });
              }}
              onClosedError={() => load({ silent: true })}
            />
          )}
        </div>

        <div className="xl:col-start-1 xl:row-start-1">
          <Results election={election} results={results} verification={verification} headHash={headHash} />
        </div>
      </div>

      <div className="mt-14 border-t border-rule pt-10">
        <LedgerExplorer
          electionId={election.id}
          candidates={election.candidates}
          brokenIndex={verification.valid ? null : verification.brokenIndex}
          refreshKey={`${verification.valid}:${verification.length}:${headHash}`}
          onVerified={() => load({ silent: true })}
        />
      </div>
    </div>
  );
}

export default function Election() {
  const { id } = useParams();
  return <ElectionView key={id} id={id} />; // fresh state (receipt, form) per election
}
