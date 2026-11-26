import { Link, NavLink, Route, Routes } from 'react-router-dom';
import Admin from './pages/Admin.jsx';
import Election from './pages/Election.jsx';
import Home from './pages/Home.jsx';

function BrandMark() {
  return (
    <span className="flex size-10 items-center justify-center rounded-xl bg-accent text-white shadow-sm" aria-hidden="true">
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
        <path d="M4 7.5 12 3l8 4.5v9L12 21l-8-4.5v-9Z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
        <path d="m4.5 7.7 7.5 4.4 7.5-4.4M12 12.1V20" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
        <path d="m8 5.2 8 4.6" stroke="currentColor" strokeWidth="1.4" />
      </svg>
    </span>
  );
}

const navClass = ({ isActive }) =>
  `rounded-lg px-3.5 py-2 text-sm font-semibold transition-colors ${
    isActive ? 'bg-accent/10 text-accent' : 'text-ink-soft hover:bg-paper hover:text-ink'
  }`;

function Layout({ children }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-20 border-b border-rule/80 bg-sheet/90 backdrop-blur-xl">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
          <Link to="/" className="flex min-w-0 items-center gap-3 text-ink" aria-label="BlockEVM home">
            <BrandMark />
            <span className="min-w-0">
              <span className="block text-lg font-extrabold leading-tight tracking-tight">BlockEVM</span>
              <span className="hidden text-[0.65rem] font-semibold uppercase tracking-[0.16em] text-ink-soft sm:block">Blockchain-enabled electronic voting</span>
            </span>
          </Link>
          <nav className="flex items-center gap-1 rounded-xl bg-paper/80 p-1" aria-label="Main navigation">
            <NavLink to="/" end className={navClass}>Elections</NavLink>
            <NavLink to="/admin" className={navClass}>Admin</NavLink>
          </nav>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 sm:py-12">{children}</main>

      <footer className="mt-10 border-t border-rule bg-sheet">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-6 text-xs leading-relaxed text-ink-soft sm:px-6 sm:flex-row sm:items-center sm:justify-between">
          <p><span className="font-bold text-ink">BlockEVM</span> · A blockchain voting showcase project</p>
          <p className="max-w-2xl sm:text-right">Educational demonstration only — not for real elections. The ledger is centralized and tamper-evident, not decentralized.</p>
        </div>
      </footer>
    </div>
  );
}

function NotFound() {
  return (
    <div className="mx-auto max-w-xl rounded-2xl border border-rule bg-sheet p-8 text-center shadow-sm">
      <span className="mx-auto flex size-12 items-center justify-center rounded-full bg-paper text-ink-soft">404</span>
      <h1 className="display mt-5 text-3xl">Page not found</h1>
      <p className="mt-3 text-ink-soft">That address doesn’t lead anywhere in BlockEVM.</p>
      <Link to="/" className="mt-6 inline-flex rounded-xl bg-accent px-4 py-2.5 font-semibold text-white transition hover:bg-accent-dark">Back to elections</Link>
    </div>
  );
}

export default function App() {
  return (
    <Layout>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/elections/:id" element={<Election />} />
        <Route path="/admin" element={<Admin />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </Layout>
  );
}
