import { useNow } from '../clock';
import { useParams } from 'react-router-dom';
import { useTracker } from '../tracker/useTracker';
import TrackerView from '../tracker/TrackerView';
import Icon, { type IconName } from '../ui/Icon';
import Pigeon from '../ui/Pigeon';
import { Card } from '../ui/kit';

function Message({ icon, title, body }: { icon: IconName; title: string; body: string }) {
  return (
    <main className="grid min-h-full place-items-center bg-paper p-6">
      <Card className="max-w-sm p-6 text-center">
        <Icon name={icon} size={40} className="mx-auto" />
        <h1 className="mt-3 text-2xl font-bold">{title}</h1>
        <p className="mt-1 text-ink-soft">{body}</p>
      </Card>
    </main>
  );
}

export default function Tracker() {
  const { flightId } = useParams();
  const state = useTracker(flightId);
  const now = useNow(1000);
  switch (state.status) {
    case 'loading':
      return (
        <main className="grid min-h-full place-items-center bg-paper p-6">
          <div className="text-center">
            <div className="mx-auto w-fit animate-bob">
              <Pigeon size={90} flying />
            </div>
            <p className="mt-2 font-display text-xl font-semibold">Looking for your pigeon...</p>
          </div>
        </main>
      );
    case 'offline':
      return <Message icon="warning" title="The tracker is grounded" body="This build has no server connection, so it cannot track pigeons. They are free as birds." />;
    case 'not_found':
      return <Message icon="question" title="No pigeon answers to this tracking number" body="Check the link or the QR code and try again." />;
    case 'error':
      return <Message icon="warning" title="Could not reach the loft" body="We will keep flapping at it." />;
    case 'ready':
      return <TrackerView data={state.data} now={now} />;
  }
}
