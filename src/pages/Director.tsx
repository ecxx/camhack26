import { Link } from 'react-router-dom';

export default function Director() {
  return (
    <main className="p-6">
      <h1 className="text-xl font-semibold">Director panel (placeholder)</h1>
      <p className="mt-2 font-mono text-sm text-slate-600"></p>
      <Link className="mt-4 inline-block text-sky-700 underline" to="/">
        Home
      </Link>
    </main>
  );
}
