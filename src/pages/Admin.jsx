import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, clearToken, getToken } from '../api.js';
import { CopyButton, ErrorNotice, Loading, StatusBadge, formatDate, plural } from '../components/ui.jsx';

const MAX_CANDIDATES = 10;
const MAX_CODES = 200;

const btn =
  'rounded-xl border border-rule bg-sheet px-3.5 py-2 text-sm font-semibold text-ink transition hover:border-accent/40 hover:bg-paper disabled:cursor-not-allowed disabled:opacity-50';
const btnDanger =
  'rounded-xl border border-red-200 bg-white px-3.5 py-2 text-sm font-semibold text-broken transition hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50';
const btnPrimary =
  'rounded-xl bg-accent px-4 py-2.5 font-semibold text-white shadow-sm transition hover:bg-accent-dark disabled:cursor-not-allowed disabled:opacity-50';
const input = 'mt-1 w-full rounded-xl border border-rule bg-paper px-3.5 py-2.5 text-ink outline-none transition placeholder:text-ink-soft/60 focus:border-accent focus:bg-white focus:ring-4 focus:ring-accent/10';

const slug = (s) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40) || 'election';

// ---------- login ----------

function Login({ onLoggedIn }) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await api.adminLogin(password);
      setPassword('');
      onLoggedIn();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="max-w-md">
      <p className="text-xs font-bold uppercase tracking-[0.16em] text-accent">BlockEVM administration</p>
      <h1 className="display mt-2 text-4xl sm:text-5xl">Welcome back</h1>
      <p className="mt-3 text-ink-soft">Sign in to create elections, manage voting passes, and view results.</p>
      <form onSubmit={submit} className="mt-8 rounded-2xl border border-rule bg-sheet p-6 shadow-sm">
        <label htmlFor="admin-password" className="block font-semibold">
          Admin password
        </label>
        <input
          id="admin-password"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="current-password"
          className={input}
        />
        {error && (
          <p role="alert" className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3 font-semibold text-broken">
            {error}
          </p>
        )}
        <button type="submit" disabled={busy || password === ''} className={`${btnPrimary} mt-5 w-full`}>
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
    </div>
  );
}

// ---------- voting passes, shown once ----------

function CodesPanel({ title, codes, onDismiss }) {
  const heading = useRef(null);
  useEffect(() => heading.current?.focus(), []);
  const text = codes.join('\n');

  function download() {
    const url = URL.createObjectURL(new Blob([`${text}\n`], { type: 'text/plain' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `voting-passes-${slug(title)}.txt`;
    document.body.append(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  return (
    <section aria-labelledby="codes-heading" className="rounded-2xl border border-amber-200 bg-amber-50/70 p-5 shadow-sm">
      <h2 id="codes-heading" ref={heading} tabIndex={-1} className="display text-2xl outline-none">
        {plural(codes.length, 'voting pass')} for “{title}”
      </h2>
      <p className="mt-2 font-semibold text-broken">Save these voting passes now — they are shown only once.</p>
      <p className="mt-1 text-sm text-ink-soft">
        Only a secure hash of each pass is stored. We cannot show these exact passes again later, but you can generate more for an open election.
      </p>
      <ul className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {codes.map((c) => (
          <li key={c} className="rounded-xl border border-amber-200 bg-white px-3 py-2.5 font-mono text-lg tracking-wide">
            {c}
          </li>
        ))}
      </ul>
      <div className="mt-5 flex flex-wrap gap-3">
        <CopyButton text={text} label="Copy all passes" />
        <button type="button" onClick={download} className={btn}>
          Download .txt
        </button>
        <button type="button" onClick={onDismiss} className={btn}>
          I’ve saved these passes
        </button>
      </div>
    </section>
  );
}

// ---------- create election ----------

function CreateElection({ onCreated, onAuthError }) {
  const nextKey = useRef(2);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [candidates, setCandidates] = useState([
    { key: 0, name: '' },
    { key: 1, name: '' },
  ]);
  const [voterCount, setVoterCount] = useState('5');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const setName = (key, name) =>
    setCandidates((list) => list.map((c) => (c.key === key ? { ...c, name } : c)));
  const addCandidate = () =>
    setCandidates((list) => [...list, { key: nextKey.current++, name: '' }]);
  const removeCandidate = (key) => setCandidates((list) => list.filter((c) => c.key !== key));

  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    const count = Number(voterCount);
    if (!Number.isInteger(count) || count < 1 || count > MAX_CODES) {
      setError(`Voting passes must be a whole number from 1 to ${MAX_CODES}`);
      return;
    }
    setBusy(true);
    setError('');
    try {
      const names = candidates.map((c) => c.name.trim()).filter(Boolean);
      const result = await api.createElection({
        title: title.trim(),
        description: description.trim(),
        candidates: names,
        voterCount: count,
      });
      setTitle('');
      setDescription('');
      setCandidates([
        { key: nextKey.current++, name: '' },
        { key: nextKey.current++, name: '' },
      ]);
      setVoterCount('5');
      onCreated(result);
    } catch (err) {
      if (err.status === 401) onAuthError();
      else setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="rounded-2xl border border-rule bg-sheet p-5 shadow-sm">
      <h2 className="display text-2xl">Create a new election</h2>
      <p className="mt-2 text-sm text-ink-soft">Set the election details, add candidates, and choose how many one-time voting passes to issue.</p>

      <label htmlFor="new-title" className="mt-5 block font-semibold">
        Title
      </label>
      <input
        id="new-title"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        maxLength={120}
        placeholder="e.g. College Student Council Election 2026"
        className={input}
      />

      <label htmlFor="new-description" className="mt-4 block font-semibold">
        Description <span className="font-normal text-ink-soft">(optional)</span>
      </label>
      <textarea
        id="new-description"
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        maxLength={500}
        rows={3}
        placeholder="Briefly explain what this election is for…"
        className={input}
      />

      <fieldset className="mt-5">
        <legend className="font-semibold">Candidates (2 to {MAX_CANDIDATES})</legend>
        <div className="mt-2 space-y-2">
          {candidates.map((c, i) => (
            <div key={c.key} className="flex items-center gap-2">
              <input
                value={c.name}
                onChange={(e) => setName(c.key, e.target.value)}
                aria-label={`Candidate ${i + 1} name`}
                placeholder={`Candidate ${i + 1} name`}
                maxLength={80}
                className="w-full rounded-xl border border-rule bg-paper px-3.5 py-2.5 outline-none focus:border-accent focus:ring-4 focus:ring-accent/10"
              />
              <button
                type="button"
                onClick={() => removeCandidate(c.key)}
                disabled={candidates.length <= 2}
                aria-label={`Remove candidate ${i + 1}`}
                className={btn}
              >
                Remove
              </button>
            </div>
          ))}
        </div>
        <button
          type="button"
          onClick={addCandidate}
          disabled={candidates.length >= MAX_CANDIDATES}
          className={`${btn} mt-3`}
        >
          Add candidate
        </button>
      </fieldset>

      <label htmlFor="new-voters" className="mt-5 block font-semibold">
        Voting passes to generate
      </label>
      <p className="mt-1 text-xs text-ink-soft">Each pass can be used once. You can generate up to {MAX_CODES} passes at a time.</p>
      <input
        id="new-voters"
        type="number"
        inputMode="numeric"
        min={1}
        max={MAX_CODES}
        value={voterCount}
        onChange={(e) => setVoterCount(e.target.value)}
        className={`${input} block max-w-40`}
      />

      {error && (
        <p role="alert" className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3 font-semibold text-broken">
          {error}
        </p>
      )}

      <button type="submit" disabled={busy} className={`${btnPrimary} mt-5`}>
        {busy ? 'Creating…' : 'Create election'}
      </button>
    </form>
  );
}

// ---------- one election in the manage list ----------

function ElectionRow({ election: e, demoMode, busy, message, onAddCodes, onClose, onTamper, onDelete }) {
  const [confirm, setConfirm] = useState(null); // null | 'close' | 'delete'
  const [count, setCount] = useState('5');
  const open = e.status === 'open';

  const countNum = Number(count);
  const countOk = Number.isInteger(countNum) && countNum >= 1 && countNum <= MAX_CODES;

  return (
    <li className="rounded-2xl border border-rule bg-sheet p-5 shadow-sm">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h3 className="display text-xl">
          <Link to={`/elections/${e.id}`} className="hover:text-accent hover:underline underline-offset-4">
            {e.title}
          </Link>
        </h3>
        <StatusBadge status={e.status} />
        {demoMode && e.tampered && (
          <span className="rounded-full border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-bold text-broken">
            Tampered
          </span>
        )}
      </div>
      <p className="mt-1 text-sm text-ink-soft">
        {plural(e.voteCount, 'vote')} · Created {formatDate(e.createdAt)}
      </p>

      {message && (
        <p
          role={message.kind === 'error' ? 'alert' : 'status'}
          className={`mt-3 border-l-4 bg-sheet p-3 font-semibold ${
            message.kind === 'error' ? 'border-broken text-broken' : 'border-accent text-ink'
          }`}
        >
          {message.text}
        </p>
      )}

      {confirm ? (
        <div role="alertdialog" aria-label="Confirm action" className="mt-4 rounded-xl border border-red-200 bg-red-50 p-4">
          <p className="font-semibold">
            {confirm === 'close'
              ? 'End this election? Voting will stop and an election-closed record will be added. This cannot be undone.'
              : 'Delete this election, its ledger and its voting passes? This cannot be undone.'}
          </p>
          <div className="mt-3 flex flex-wrap gap-3">
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                const action = confirm;
                setConfirm(null);
                await (action === 'close' ? onClose(e) : onDelete(e));
              }}
              className={btnDanger}
            >
              {confirm === 'close' ? 'Yes, end election' : 'Yes, delete election'}
            </button>
            <button type="button" onClick={() => setConfirm(null)} className={btn}>
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {open && (
            <button type="button" disabled={busy} onClick={() => setConfirm('close')} className={btn}>
              End election
            </button>
          )}
          {demoMode && (
            <button
              type="button"
              disabled={busy || (!e.tampered && e.voteCount === 0)}
              onClick={() => onTamper(e)}
              title={!e.tampered && e.voteCount === 0 ? 'Cast at least one vote first' : undefined}
              className={btn}
            >
              {e.tampered ? 'Restore altered record' : 'Alter a record (demo)'}
            </button>
          )}
          <button type="button" disabled={busy} onClick={() => setConfirm('delete')} className={btnDanger}>
            Delete
          </button>
        </div>
      )}

      {open && !confirm && (
        <form
          className="mt-4 flex flex-wrap items-end gap-3 rounded-xl bg-paper p-3"
          onSubmit={(ev) => {
            ev.preventDefault();
            if (countOk && !busy) onAddCodes(e, countNum);
          }}
        >
          <div>
            <label htmlFor={`more-${e.id}`} className="block text-sm font-semibold">
              Additional voting passes
            </label>
            <input
              id={`more-${e.id}`}
              type="number"
              inputMode="numeric"
              min={1}
              max={MAX_CODES}
              value={count}
              onChange={(ev) => setCount(ev.target.value)}
              className="mt-1 w-28 rounded-xl border border-rule bg-paper px-3 py-2 outline-none focus:border-accent focus:ring-4 focus:ring-accent/10"
            />
          </div>
          <button type="submit" disabled={busy || !countOk} className={btn}>
            Generate passes
          </button>
        </form>
      )}
    </li>
  );
}

// ---------- dashboard ----------

function Dashboard({ onLoggedOut }) {
  const [elections, setElections] = useState(null);
  const [demoMode, setDemoMode] = useState(false);
  const [error, setError] = useState('');
  const [codes, setCodes] = useState(null); // { title, codes } | null; lives in memory only
  const [busyId, setBusyId] = useState(null);
  const [message, setMessage] = useState(null); // { id, kind, text }

  const load = useCallback(async () => {
    try {
      const data = await api.listElections();
      setElections(data.elections);
      setDemoMode(Boolean(data.demoMode));
      setError('');
    } catch (err) {
      setError(err.message);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  function logout() {
    clearToken();
    onLoggedOut();
  }

  /** Run one admin action on one election; a 401 sends the admin back to the login form. */
  async function run(election, fn) {
    setBusyId(election.id);
    setMessage(null);
    try {
      await fn();
    } catch (err) {
      if (err.status === 401) onLoggedOut();
      else setMessage({ id: election.id, kind: 'error', text: err.message });
    } finally {
      setBusyId(null);
    }
  }

  const addCodes = (e, count) =>
    run(e, async () => {
      const { codes: fresh } = await api.addVoters(e.id, count);
      setCodes({ title: e.title, codes: fresh });
    });

  const close = (e) =>
    run(e, async () => {
      await api.closeElection(e.id);
      setMessage({ id: e.id, kind: 'info', text: 'Election closed. A final record has been added to the ledger.' });
      await load();
    });

  const tamper = (e) =>
    run(e, async () => {
      const r = await api.tamperElection(e.id);
      setMessage({
        id: e.id,
        kind: 'info',
        text: r.tampered
          ? `Record #${r.blockIndex} was altered without re-hashing. Open the election and choose Verify ledger integrity.`
          : `Record #${r.blockIndex} restored. Run the ledger integrity check again to confirm it is valid.`,
      });
      await load();
    });

  const remove = (e) =>
    run(e, async () => {
      await api.deleteElection(e.id);
      await load();
    });

  const activeElections = elections?.filter((e) => e.status === 'open').length ?? 0;
  const totalVotes = elections?.reduce((total, e) => total + e.voteCount, 0) ?? 0;

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div><p className="text-xs font-bold uppercase tracking-[0.16em] text-accent">Control center</p><h1 className="display mt-1 text-4xl sm:text-5xl">Admin dashboard</h1><p className="mt-2 text-ink-soft">Create elections, issue voting passes, and monitor participation.</p></div>
        <button type="button" onClick={logout} className={btn}>
          Sign out
        </button>
      </div>
      <div className="mt-7 grid gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border border-rule bg-sheet p-4"><p className="text-sm text-ink-soft">Total elections</p><p className="mt-1 text-2xl font-extrabold tracking-tight">{elections === null ? '—' : elections.length}</p></div>
        <div className="rounded-2xl border border-rule bg-sheet p-4"><p className="text-sm text-ink-soft">Open elections</p><p className="mt-1 text-2xl font-extrabold tracking-tight">{elections === null ? '—' : activeElections}</p></div>
        <div className="rounded-2xl border border-rule bg-sheet p-4"><p className="text-sm text-ink-soft">Votes recorded</p><p className="mt-1 text-2xl font-extrabold tracking-tight">{elections === null ? '—' : totalVotes}</p></div>
      </div>
      {demoMode && (
        <p className="mt-3 max-w-prose rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          Demo mode is on, so the tamper controls are available. Turn it off by setting DEMO_MODE to
          false.
        </p>
      )}

      {codes && (
        <div className="mt-8">
          <CodesPanel title={codes.title} codes={codes.codes} onDismiss={() => setCodes(null)} />
        </div>
      )}

      <div className="mt-10 grid items-start gap-6 xl:grid-cols-[minmax(19rem,0.8fr)_minmax(0,1.2fr)]">
        <CreateElection
          onAuthError={onLoggedOut}
          onCreated={(result) => {
            setCodes({ title: result.election.title, codes: result.codes });
            load();
          }}
        />

        <section aria-labelledby="manage-heading">
          <h2 id="manage-heading" className="display text-2xl">
            Manage elections
          </h2>
          <div className="mt-4">
            {error && <ErrorNotice message={error} onRetry={load} />}
            {!error && elections === null && <Loading>Loading elections…</Loading>}
            {elections?.length === 0 && <div className="rounded-2xl border border-dashed border-rule bg-sheet p-6 text-sm text-ink-soft">No elections yet. Use the form to create your first election.</div>}
            {elections?.length > 0 && (
              <ul className="grid gap-3">
                {elections.map((e) => (
                  <ElectionRow
                    key={e.id}
                    election={e}
                    demoMode={demoMode}
                    busy={busyId === e.id}
                    message={message?.id === e.id ? message : null}
                    onAddCodes={addCodes}
                    onClose={close}
                    onTamper={tamper}
                    onDelete={remove}
                  />
                ))}
              </ul>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

// ---------- page ----------

export default function Admin() {
  const [authed, setAuthed] = useState(() => Boolean(getToken()));
  useEffect(() => {
    document.title = 'Admin · BlockEVM';
  }, []);
  if (!authed) return <Login onLoggedIn={() => setAuthed(true)} />;
  return <Dashboard onLoggedOut={() => setAuthed(false)} />;
}
