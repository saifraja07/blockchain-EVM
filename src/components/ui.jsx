import { useState } from 'react';

export const CANDIDATE_COLORS = [
  '#3158d8', '#0f8a7a', '#c2410c', '#7c3aed', '#a16207',
  '#be185d', '#3f6212', '#0369a1', '#9f1239', '#475569',
];

export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function formatDate(iso) {
  try {
    return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));
  } catch {
    return '';
  }
}

export function StatusBadge({ status }) {
  const open = status === 'open';
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold ${open ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>
      <span aria-hidden="true" className={`size-1.5 rounded-full ${open ? 'bg-emerald-500' : 'bg-slate-400'}`} />
      {open ? 'Voting open' : 'Closed'}
    </span>
  );
}

export function Loading({ children = 'Loading…' }) {
  return (
    <div role="status" className="flex items-center justify-center gap-3 py-12 text-sm font-medium text-ink-soft">
      <span className="size-5 animate-spin rounded-full border-2 border-rule border-t-accent" aria-hidden="true" />
      {children}
    </div>
  );
}

export function ErrorNotice({ message, onRetry }) {
  return (
    <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-4">
      <p className="font-bold text-broken">Something went wrong</p>
      <p className="mt-1 text-sm text-red-900">{message}</p>
      {onRetry && <button type="button" onClick={onRetry} className="mt-3 rounded-lg border border-red-200 bg-white px-3 py-2 text-sm font-semibold text-red-800 transition hover:bg-red-100">Try again</button>}
    </div>
  );
}

/** A hash or other long hex value. `short` keeps the ends and shows the full value on hover. */
export function Hash({ value, short = false, className = '' }) {
  if (!value) return null;
  const text = short && value.length > 20 ? `${value.slice(0, 10)}…${value.slice(-6)}` : value;
  return <code title={short ? value : undefined} className={`break-all font-mono text-[0.8125rem] ${className}`}>{text}</code>;
}

export function CopyButton({ text, label = 'Copy' }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      /* clipboard blocked: the text stays selectable on screen */
    }
  }
  return (
    <button type="button" onClick={copy} className="rounded-xl border border-rule bg-white px-3.5 py-2 text-sm font-semibold text-ink transition hover:border-accent/40 hover:bg-paper">
      {copied ? 'Copied!' : label}
    </button>
  );
}
