import { describe, expect, it } from 'vitest';
import { computeStartedDates } from './bggSessions';

const play = (id: number, playDate: string, noWinStats = false) => ({ id, playDate, noWinStats });

describe('computeStartedDates', () => {
  it('leaves regular one-sitting plays alone', () => {
    const result = computeStartedDates([play(1, '2026-05-10'), play(2, '2026-05-11')]);
    expect([...result.values()]).toEqual([null, null]);
  });

  it('chains flagged sittings into the finishing play', () => {
    const result = computeStartedDates([
      play(3, '2025-12-24'),
      play(1, '2025-11-30', true),
      play(2, '2025-12-07', true),
      play(4, '2025-12-22', true)
    ]);
    expect(result.get(1)).toBeNull(); // the start
    expect(result.get(2)).toBe('2025-11-30');
    expect(result.get(4)).toBe('2025-11-30'); // 15 day gap still chains
    expect(result.get(3)).toBe('2025-11-30'); // the finish
  });

  it('starts fresh after a finish', () => {
    const result = computeStartedDates([play(1, '2026-01-01', true), play(2, '2026-01-02'), play(3, '2026-01-03')]);
    expect(result.get(2)).toBe('2026-01-01');
    expect(result.get(3)).toBeNull();
  });

  it('does not attach a play to an abandoned game', () => {
    const result = computeStartedDates([
      play(1, '2026-01-01', true),
      play(2, '2026-03-01'),
      play(3, '2026-03-02', true)
    ]);
    expect(result.get(2)).toBeNull();
    expect(result.get(3)).toBeNull();
  });

  it('orders a same-day sitting before the finish regardless of id', () => {
    const result = computeStartedDates([
      play(1, '2026-01-02'),
      play(2, '2026-01-02', true),
      play(3, '2026-01-01', true)
    ]);
    expect(result.get(2)).toBe('2026-01-01');
    expect(result.get(1)).toBe('2026-01-01');
  });
});
