import { describe, expect, it } from 'vitest';
import { stampCopy } from '../../../copy/templates';
import { stampView } from '../stamp';

const sent = Date.UTC(2026, 10, 28, 14, 14); // 14:14 UTC, 09:14 in New York
const now = sent + 60_000;

describe('stampView', () => {
  it('shows no marker when the zones give the same time', () => {
    const v = stampView(sent, 'Europe/London', 'Europe/London', now, false);
    expect(v.differs).toBe(false);
    expect(v.text).toBe('14:14');
  });
  it('treats two zones with the same offset as equal', () => {
    expect(stampView(sent, 'Europe/London', 'UTC', now, false).differs).toBe(false);
  });
  it('shows the body clock first when the zones differ', () => {
    const v = stampView(sent, 'America/New_York', 'Europe/London', now, false);
    expect(v).toEqual({ differs: true, text: '09:14', label: stampCopy.showLocal });
  });
  it('shows the local time after a tap', () => {
    const v = stampView(sent, 'America/New_York', 'Europe/London', now, true);
    expect(v.differs).toBe(true);
    expect(v.text).toBe(`14:14 (${stampCopy.localSuffix})`);
    expect(v.label).toBe(stampCopy.showBodyClock);
  });
  it('falls back to UTC for an unknown zone', () => {
    expect(stampView(sent, 'Not/AZone', 'UTC', now, false).differs).toBe(false);
  });
});
