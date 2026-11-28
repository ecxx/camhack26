import { notFoundCopy } from '../copy/templates';
import Icon from '../ui/Icon';
import Pigeon from '../ui/Pigeon';
import { Card, LinkButton } from '../ui/kit';

/** Fallback for an unknown path. */
export default function NotFound() {
  return (
    <main className="grid min-h-full place-items-center bg-paper p-6">
      <Card className="max-w-sm space-y-3 p-6 text-center">
        <div className="mx-auto w-fit animate-bob">
          <Pigeon size={90} skin="classic" personality="chaotic" mood="dizzy" />
        </div>
        <h1 className="text-2xl font-bold">{notFoundCopy.title}</h1>
        <p className="text-ink-soft">{notFoundCopy.body}</p>
        <LinkButton to="/inbox" tone="coral">
          <Icon name="envelope" size={18} /> {notFoundCopy.action}
        </LinkButton>
      </Card>
    </main>
  );
}
