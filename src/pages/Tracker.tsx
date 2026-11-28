import { Link, useParams } from 'react-router-dom';

export default function Tracker() {
  const { flightId } = useParams();
  return (
    <main className="p-6">
      <h1 className="text-xl font-semibold">Parcel tracker (placeholder)</h1>
      <p className="mt-2 font-mono text-sm text-slate-600">{flightId}</p>
      <Link className="mt-4 inline-block text-sky-700 underline" to="/">
        Home
      </Link>
    </main>
  );
}
