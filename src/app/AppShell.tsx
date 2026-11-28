import { Outlet, NavLink, useLocation } from "react-router-dom";
import { useSeedBalance, useReturnSweeper, useSession } from "../api/contract";
import ErrorBoundary from "./ErrorBoundary";

/** Calls the sweeper hook once. Renders nothing. A throw (stub) is caught by the boundary around it. */
function ReturnSweeper() {
  useReturnSweeper();
  return null;
}

function SeedBalance() {
  const seeds = useSeedBalance();
  if (seeds.loading) return null;
  return (
    <span
      title="Seeds"
      className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900"
    >
      🌾 {seeds.data}
    </span>
  );
}

const linkCls = ({ isActive }: { isActive: boolean }) =>
  `rounded px-2 py-1 text-sm ${isActive ? "bg-sky-100 font-semibold text-sky-800" : "text-slate-700 hover:bg-slate-100"}`;

/** Top nav for the gated pages, then the page. Mounts the return sweeper once. */
export default function AppShell() {
  const session = useSession();
  const { pathname } = useLocation();
  return (
    <div className="flex h-full flex-col">
      <header className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-slate-200 bg-white px-3 py-2">
        <nav className="flex items-center gap-1">
          <NavLink to="/inbox" className={linkCls}>
            Inbox
          </NavLink>
          <NavLink to="/pigeons" className={linkCls}>
            Pigeons
          </NavLink>
          <NavLink to="/" end className={linkCls}>
            Map
          </NavLink>
        </nav>
        <span className="ml-auto flex items-center gap-2 text-xs text-slate-600">
          {session.profile && (
            <span className="max-w-[40vw] truncate">
              🕊 {session.profile.username}
            </span>
          )}
          <ErrorBoundary fallback={null}>
            <SeedBalance />
          </ErrorBoundary>
        </span>
      </header>
      <ErrorBoundary fallback={null}>
        <ReturnSweeper />
      </ErrorBoundary>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <ErrorBoundary resetKey={pathname}>
          <Outlet />
        </ErrorBoundary>
      </div>
    </div>
  );
}
