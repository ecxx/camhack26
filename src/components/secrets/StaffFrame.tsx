import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import Pigeon from '../../ui/Pigeon';

/** Page frame for the staff screens under /secrets. Light variant of the booth look. */
export default function StaffFrame({ title, note, dark, children, wide }: { title: string; note?: string; dark?: boolean; children: ReactNode; wide?: boolean }) {
  return (
    <div className={dark ? 'min-h-full bg-ink text-paper' : 'min-h-full bg-paper text-ink'}>
      <div className={`mx-auto space-y-6 px-4 py-6 md:px-8 ${wide ? 'max-w-6xl' : 'max-w-xl'}`}>
        <header className="flex flex-wrap items-center gap-3">
          <Pigeon size={44} skin="night" personality="showoff" />
          <div className="min-w-0">
            <h1 className="text-3xl font-bold">{title}</h1>
            {note && <p className={dark ? 'text-sm text-paper/70' : 'text-sm text-ink-soft'}>{note}</p>}
          </div>
          <Link to="/secrets" className={`ml-auto text-sm font-bold underline ${dark ? 'text-sun' : ''}`}>
            Secrets
          </Link>
        </header>
        {children}
      </div>
    </div>
  );
}
