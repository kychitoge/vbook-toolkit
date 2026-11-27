import { describe, it, expect } from 'vitest';
import { matchWhen } from '../when';

describe('skin when conditions (§6)', () => {
  it('matches pages, dark, and time ranges including midnight wrap', () => {
    expect(matchWhen(undefined, { first: true, dark: false, minute: 600 })).toBe(true);
    expect(matchWhen({ pages: 'first' }, { first: true, dark: false, minute: 600 })).toBe(true);
    expect(matchWhen({ pages: 'first' }, { first: false, dark: false, minute: 600 })).toBe(false);
    expect(matchWhen({ pages: 'other' }, { first: false, dark: false, minute: 600 })).toBe(true);

    // Midnight wrap: 20:00-05:30
    expect(matchWhen({ time: '20:00-05:30' }, { first: false, dark: false, minute: 22 * 60 })).toBe(true);
    expect(matchWhen({ time: '20:00-05:30' }, { first: false, dark: false, minute: 3 * 60 })).toBe(true);
    expect(matchWhen({ time: '20:00-05:30' }, { first: false, dark: false, minute: 12 * 60 })).toBe(false);

    // No clock -> time condition is false (§6)
    expect(matchWhen({ time: '00:00-23:59' }, { first: false, dark: false, minute: null })).toBe(false);
  });
});
