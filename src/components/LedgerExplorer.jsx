import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { CopyButton, ErrorNotice, Hash, Loading, formatDate, plural } from './ui.jsx';

const PAGE_SIZE = 30;

const TYPE_STYLE = {
  GENESIS: 'bg-slate-100 text-slate-700',
  VOTE: 'bg-blue-50 text-blue-700',
  CLOSE: 'bg-emerald-50 text-emerald-700',
};

const TYPE_LABEL = { GENESIS: 'Election created', VOTE: 'Vote recorded', CLOSE: 'Election closed' };

function TypeChip({ type }) {
  return (
    <span
      className={`rounded-full px-2.5 py-1 text-xs font-bold ${
        TYPE_STYLE[type] ?? 'border border-rule text-ink-soft'
      }`}
    >
      {TYPE_LABEL[type] ?? type}
    </span>
  );
}

function Field({ label, children }) {
  return (
    <div className="grid gap-x-4 gap-y-0.5 sm:grid-cols-[9rem_1fr]">
      <dt className="text-sm font-semibold text-ink-soft">{label}</dt>
      <dd className="min-w-0">{children}</dd>
    </div>
  );
}

function BlockCard({ block, candidateName, state }) {
  // state: 'ok' | 'broken' | 'after'
  const broken = state === 'broken';
  const after = state === 'after';
  return (
    <details
      open={broken || undefined}
      className={`overflow-hidden rounded-xl border bg-sheet ${broken ? 'border-2 border-broken' : 'border-rule'} ${
        after ? 'opacity-70' : ''
      }`}
    >
      <summary className="flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 transition hover:bg-paper/70">
        <span className="display text-xl">#{block.index}</span>
        <TypeChip type={block.type} />
        {block.type === 'VOTE' && (
          <span className="font-semibold">{candidateName ?? block.candidateId}</span>
        )}
        <Hash value={block.hash} short className="text-ink-soft" />
        {broken && <span className="font-semibold text-broken">Integrity issue here</span>}
        {after && <span className="text-sm text-ink-soft">After the issue, not counted</span>}
      </summary>
      <dl className="space-y-3 border-t border-rule px-4 py-4">
        <Field label="Index">{block.index}</Field>
        <Field label="Type">{block.type}</Field>
        <Field label="Timestamp">
          <span className="font-mono text-[0.8125rem] break-all">{block.timestamp}</span>{' '}
          <span className="text-sm text-ink-soft">({formatDate(block.timestamp)})</span>
        </Field>
        {block.type === 'VOTE' && (
          <>
            <Field label="One-time vote marker">
              <Hash value={block.nullifier} />
            </Field>
            <Field label="Selected candidate">
              {candidateName ? `${candidateName} ` : ''}
              <span className="font-mono text-[0.8125rem] text-ink-soft">({block.candidateId})</span>
            </Field>
          </>
        )}
        <Field label="Previous record hash">
          <Hash value={block.prevHash} />
        </Field>
        <Field label="Proof-of-work nonce">
          <span className="font-mono text-[0.8125rem]">{block.nonce}</span>
        </Field>
        <Field label="Record hash">
          <Hash value={block.hash} />
        </Field>
      </dl>
    </details>
  );
}

function ChainLink() {
  // The line that joins two blocks: each block's prevHash is the hash above it.
  return <span aria-hidden="true" className="mx-auto block h-3 w-0.5 bg-ink-soft" />;
}

function VerifyResult({ result }) {
  if (result.valid) {
    return (
      <div role="status" className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4">
        <p className="font-semibold text-valid">
          <span aria-hidden="true">✓ </span>Ledger integrity verified
        </p>
        <p className="mt-1">
          {plural(result.length, 'record')} checked: every hash matches its contents, every link
          matches, every hash meets the difficulty, and no nullifier repeats.
        </p>
        {result.headHash && (
          <div className="mt-2 flex flex-wrap items-start gap-3">
            <span className="text-sm font-semibold">Head hash</span>
            <Hash value={result.headHash} className="min-w-0 flex-1" />
          </div>
        )}
        <p className="mt-2 text-sm text-ink-soft">Checked at {result.checkedAt}</p>
      </div>
    );
  }
  return (
    <div role="alert" className="mt-4 rounded-xl border border-red-200 bg-red-50 p-4">
      <p className="font-semibold text-broken">
        Ledger integrity check failed: first affected record is #{result.brokenIndex}
      </p>
      <p className="mt-1">{result.reason}.</p>
      <p className="mt-2 text-sm text-ink-soft">Checked at {result.checkedAt}</p>
    </div>
  );
}

/**
 * Vote ledger + verify button for one election.
 * Props:
 *  - electionId, candidates: [{ id, name }]
 *  - brokenIndex: index of the first broken block from the page's own check, or null
 *  - refreshKey: any string; the chain is reloaded whenever it changes
 *  - onVerified: optional, called after a manual verify so the page can refresh its results
 */
export default function LedgerExplorer({
  electionId,
  candidates,
  brokenIndex = null,
  refreshKey = '',
  onVerified,
}) {
  const [blocks, setBlocks] = useState(null);
  const [error, setError] = useState('');
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [verifying, setVerifying] = useState(false);
  const [verifyError, setVerifyError] = useState('');
  const [result, setResult] = useState(null);
  const latest = useRef(0);

  const loadChain = useCallback(async () => {
    const mine = ++latest.current; // ignore responses that a newer request has overtaken
    try {
      const data = await api.getChain(electionId);
      if (mine !== latest.current) return;
      setBlocks(data.blocks);
      setError('');
    } catch (err) {
      if (mine !== latest.current) return;
      setError(err.message);
    }
  }, [electionId]);

  useEffect(() => {
    loadChain();
    return () => {
      latest.current += 1; // drop anything still in flight
    };
  }, [loadChain, refreshKey]);

  async function verify() {
    if (verifying) return;
    setVerifying(true);
    setVerifyError('');
    try {
      const r = await api.verifyChain(electionId);
      setResult({ ...r, checkedAt: new Date().toLocaleTimeString() });
      await loadChain();
      onVerified?.();
    } catch (err) {
      setVerifyError(err.message);
    } finally {
      setVerifying(false);
    }
  }

  const names = new Map(candidates.map((c) => [c.id, c.name]));
  // The latest manual check wins for highlighting; otherwise use the page's own check.
  const broken = result && !result.valid ? result.brokenIndex : brokenIndex;

  let visible = [];
  let hidden = 0;
  if (blocks) {
    const newestFirst = [...blocks].reverse();
    // Never hide the broken block behind "show older blocks".
    const needed = broken != null ? blocks.length - broken : 0;
    const count = Math.min(newestFirst.length, Math.max(limit, needed));
    visible = newestFirst.slice(0, count);
    hidden = newestFirst.length - count;
  }

  const rawJson = blocks ? JSON.stringify(blocks, null, 2) : '';

  return (
    <section aria-labelledby="ledger-heading">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="ledger-heading" className="display text-2xl">
          Vote ledger
        </h2>
        {blocks && <p className="text-ink-soft">{plural(blocks.length, 'record')}, newest first</p>}
      </div>
      <p className="mt-2 max-w-prose text-ink-soft">
        Every record is linked to the one before it using a cryptographic hash. If an earlier record is changed, the integrity check can detect the mismatch. Open any record to inspect its technical details.
      </p>

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={verify}
          disabled={verifying || !blocks}
          className="rounded-xl bg-accent px-4 py-2.5 font-semibold text-white shadow-sm transition hover:bg-accent-dark disabled:cursor-not-allowed disabled:opacity-50"
        >
          {verifying ? 'Checking…' : 'Verify ledger integrity'}
        </button>
        {blocks && <CopyButton text={rawJson} label="Copy ledger data" />}
      </div>

      {verifyError && (
        <p role="alert" className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3 font-semibold text-broken">
          {verifyError}
        </p>
      )}
      {result && <VerifyResult result={result} />}

      <div className="mt-6">
        {error && !blocks && <ErrorNotice message={error} onRetry={loadChain} />}
        {!error && !blocks && <Loading>Loading ledger…</Loading>}

        {blocks && (
          <ol className="m-0 list-none p-0">
            {visible.map((b, i) => {
              const state = broken == null ? 'ok' : b.index === broken ? 'broken' : b.index > broken ? 'after' : 'ok';
              return (
                <li key={b.index}>
                  {i > 0 && <ChainLink />}
                  <BlockCard block={b} candidateName={names.get(b.candidateId)} state={state} />
                </li>
              );
            })}
          </ol>
        )}

        {hidden > 0 && (
          <button
            type="button"
            onClick={() => setLimit((n) => n + PAGE_SIZE)}
            className="mt-4 rounded-xl border border-rule bg-white px-3.5 py-2 text-sm font-semibold transition hover:bg-paper"
          >
            Show older records ({hidden} more)
          </button>
        )}
      </div>
    </section>
  );
}
