import { Link, useParams } from 'react-router-dom';
import { useNow } from '../clock';
import { useTracker } from '../tracker/useTracker';
import TrackerView from '../tracker/TrackerView';

function Message({ title, body }: { title: string; body: string }) {
  return (
    <main className="mx-auto max-w-md p-6 text-center">
      <h1 className="text-xl font-semibold">{title}</h1>
      <p className="mt-2 text-slate-600">{body}</p>
      <Link className="mt-4 inline-block text-sky-700 underline" to="/">
        Home
      </Link>
    </main>
  );
}

export default function Tracker() {
  const { flightId } = useParams();
  const state = useTracker(flightId);
  const now = useNow(1000);
  switch (state.status) {
    case 'loading':
      return <Message title="Tracking..." body="Looking for your pigeon." />;
    case 'offline':
      return <Message title="Tracker offline" body="This build has no server connection, so it cannot track pigeons." />;
    case 'not_found':
      return <Message title="No pigeon with this tracking number" body="Check the link or the QR code and try again." />;
    case 'error':
      return <Message title="Could not reach the loft" body="We will keep trying." />;
    case 'ready':
      return <TrackerView data={state.data} now={now} />;
  }
}
