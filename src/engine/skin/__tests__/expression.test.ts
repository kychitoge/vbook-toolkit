import { describe, it, expect } from 'vitest';
import { evaluateExpr, evaluateNumber, renderTemplate } from '../expression';
import { ExprContext } from '../types';

const ctx: ExprContext = {
  bookName: 'Những Ký Ức Ở Bến Đò Xưa',
  chapterTitle: 'Chương VII: Ánh Đèn Khuya',
  chapterIndex: 12,
  chapterCount: 20,
  pageIndex: 3,
  pageCount: 10,
  chapterProgress: 0.425,
  bookProgress: 0.65,
  chapterSeed: 1234567,
  first: false,
  dark: false,
  timeHour: 21,
  timeMinute: 21 * 60 + 30,
  dayProgress: 0.9,
  phase: 'night',
};

describe('skin expression engine', () => {
  it('evaluates §7 template examples', () => {
    expect(renderTemplate('{page.index} / {page.count}', ctx)).toBe('3 / 10');
    expect(renderTemplate('{roman(chapter.index)} · {upper(book.name)}', ctx)).toBe(
      'XII · NHỮNG KÝ ỨC Ở BẾN ĐÒ XƯA'
    );
    expect(
      renderTemplate("{pick(chapterSeed % 4, 'Xuân', 'Hạ', 'Thu', 'Đông')}", ctx)
    ).toBe('Đông'); // 1234567 % 4 == 3 -> 'Đông'
    expect(
      renderTemplate("{phase == 'night' ? 'NIGHT WATCH' : 'DAY WATCH'}", ctx)
    ).toBe('NIGHT WATCH');
  });

  it('evaluates percent, pad, roman, math functions', () => {
    expect(evaluateExpr('percent(chapter.progress)', ctx)).toBe('42.5%');
    expect(evaluateExpr('percent(1)', ctx)).toBe('100%');
    expect(evaluateExpr('pad(7, 3)', ctx)).toBe('007');
    expect(evaluateExpr('roman(3999)', ctx)).toBe('MMMCMXCIX');
    expect(evaluateExpr('roman(0)', ctx)).toBe('');
    expect(evaluateExpr('clamp(15, 0, 10)', ctx)).toBe(10);
    expect(evaluateExpr('lerp(10, 20, 0.5)', ctx)).toBe(15);
    expect(evaluateExpr('if(first, "A", "B")', ctx)).toBe('B');
    expect(evaluateNumber('chapter.progress', ctx)).toBeCloseTo(0.425);
  });

  it('handles negative pick wrapping', () => {
    expect(evaluateExpr("pick(-1, 'a', 'b', 'c')", ctx)).toBe('c');
  });

  it('short-circuits ternary, &&, and || without evaluating dead branch', () => {
    const zeroCtx = { ...ctx, pageCount: 0 };
    expect(evaluateExpr('page.count > 0 ? page.index / page.count : 0', zeroCtx, 'err')).toBe(0);
    expect(evaluateExpr('page.count > 0 && (page.index / page.count) > 0', zeroCtx, 'err')).toBe(
      false
    );
    expect(evaluateExpr('page.count == 0 || (page.index / page.count) > 0', zeroCtx, 'err')).toBe(
      true
    );
  });

  it('rejects expressions > 512 chars and invalid syntax safely', () => {
    const longExpr = '1+'.repeat(300) + '1';
    expect(longExpr.length).toBeGreaterThan(512);
    expect(evaluateExpr(longExpr, ctx, 'fallback')).toBe('fallback');
    expect(evaluateExpr('1 / 0', ctx, 'err')).toBe('err');
    expect(evaluateExpr('chapter.index = 5', ctx, 'err')).toBe('err');
    expect(evaluateExpr('constructor', ctx, 'err')).toBe('err');
    expect(evaluateExpr('__proto__', ctx, 'err')).toBe('err');
    expect(evaluateExpr('book.name.length', ctx, 'err')).toBe('err');
  });
});
