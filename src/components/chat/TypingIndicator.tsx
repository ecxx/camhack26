import type { TypingIndicator as Typing } from '../../api/contract';
import { formatDuration } from '../../api/derive';

export default function TypingIndicator({ typing }: { typing: Typing | null }) {
  if (!typing) return null;
  const ago = typing.agoMs < 60_000 ? 'just now' : `${formatDuration(typing.agoMs)} ago`;
  return (
    <p className="text-sm italic text-slate-500" aria-live="polite">
      {typing.username} was typing… ({ago})
    </p>
  );
}
