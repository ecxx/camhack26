import type { TypingIndicator as Typing } from '../../api/contract';
import { typingLine } from '../../copy/templates';
import { agoText } from '../letters/helpers';

export default function TypingIndicator({ typing }: { typing: Typing | null }) {
  if (!typing) return null;
  const t = typingLine(typing.username, agoText(typing.agoMs));
  return (
    <div className="flex items-end gap-2" aria-live="polite">
      <div className="flex items-center gap-2 rounded-3xl rounded-bl-md border-2 border-dashed border-ink bg-white px-4 py-3">
        <span className="flex gap-1" aria-hidden>
          {[0, 1, 2].map((i) => (
            <span key={i} className="animate-blink size-2 rounded-full bg-ink" style={{ animationDelay: `${i * 0.2}s` }} />
          ))}
        </span>
      </div>
      <p className="pb-1 text-xs text-ink-soft italic">
        {t.who} <b>{t.ago}</b>
      </p>
    </div>
  );
}
