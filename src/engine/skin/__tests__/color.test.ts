import { describe, it, expect } from 'vitest';
import {
  resolveColor,
  resolveTokens,
  blendOklab,
  parseHexColor,
  quantizeMinute15,
} from '../color';
import { SkinJson } from '../types';

describe('skin color & timeline', () => {
  it('parses #rrggbb, #rrggbbaa and opacity suffixes', () => {
    const tokens = {
      ink: '#2a2420',
      muted: 'ink@55%',
      t1: 'muted',
      t2: 't1',
      t3: 't2',
      t4: 't3',
      t5: 't4',
    };
    expect(parseHexColor('#ff000080')?.a).toBeCloseTo(128 / 255, 3);
    const muted = resolveColor('muted', tokens);
    expect(muted?.r).toBe(0x2a);
    expect(muted?.a).toBeCloseTo(0.55, 3);

    const directAlpha = resolveColor('#ffffff@16%', tokens);
    expect(directAlpha?.r).toBe(255);
    expect(directAlpha?.a).toBeCloseTo(0.16, 3);

    // 4 token hops allowed (t3 -> t2 -> t1 -> muted -> ink -> #2a2420)
    expect(resolveColor('t3', tokens)).not.toBeNull();
    // 5+ token hops rejected (t4 -> t3 -> t2 -> t1 -> muted -> ink -> #2a2420)
    expect(resolveColor('t4', tokens)).toBeNull();
  });

  it('quantizes minute in 15-minute steps', () => {
    expect(quantizeMinute15(19 * 60 + 50)).toBe(19 * 60 + 45);
    expect(quantizeMinute15(20 * 60)).toBe(20 * 60);
  });

  it('switches day <-> night sharply when stops are 15 min apart and wraps midnight', () => {
    const skin: SkinJson = {
      schema: 1,
      id: 't',
      tokens: { background: '#f4efe4', text: '#2a2420' },
      timeline: [
        { at: '00:00', tokens: { background: '#1c1916', text: '#e6dccb' } },
        { at: '05:15', tokens: { background: '#1c1916', text: '#e6dccb' } },
        { at: '05:30', tokens: { background: '#f4efe4', text: '#2a2420' } },
        { at: '19:45', tokens: { background: '#f1e6d2', text: '#2a2420' } },
        { at: '20:00', tokens: { background: '#1c1916', text: '#e6dccb' } },
      ],
      palettes: [
        { when: { dark: true }, tokens: { background: '#1c1916', text: '#e6dccb' } },
      ],
    };

    const at1945 = resolveTokens(skin, { minute: 19 * 60 + 45, dark: false });
    expect(at1945.background.toLowerCase()).toBe('#f1e6d2');

    const at2000 = resolveTokens(skin, { minute: 20 * 60, dark: false });
    expect(at2000.background.toLowerCase()).toBe('#1c1916');

    const at2330 = resolveTokens(skin, { minute: 23 * 60 + 30, dark: false });
    expect(at2330.background.toLowerCase()).toBe('#1c1916');

    // Dark palette overrides daytime timeline
    const noonDark = resolveTokens(skin, { minute: 12 * 60, dark: true });
    expect(noonDark.background.toLowerCase()).toBe('#1c1916');
    expect(noonDark.text.toLowerCase()).toBe('#e6dccb');
  });

  it('blends Oklab endpoints cleanly', () => {
    const c1 = { r: 0, g: 0, b: 0, a: 1 };
    const c2 = { r: 255, g: 255, b: 255, a: 1 };
    expect(blendOklab(c1, c2, 0)).toEqual(c1);
    expect(blendOklab(c1, c2, 1)).toEqual(c2);
    const mid = blendOklab(c1, c2, 0.5);
    expect(mid.r).toBeGreaterThan(80);
    expect(mid.r).toBeLessThan(180);
  });
});
