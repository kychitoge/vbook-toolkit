import { describe, it, expect } from 'vitest';
import { ExprContext } from '../types';
import {
  evalBooleanExpr,
  evalNumericField,
  evalOptionalNumericField,
  evalStringField,
  evaluateExpr,
  renderTemplate,
  unwrapSingleExpr,
} from '../expression';
import { matchWhen } from '../when';
import { getAnchorBoxes, resolveEffectiveBodyTop, resolveRect } from '../geometry';
import {
  clampGroupRepeat,
  consumeLayerBudget,
  createRenderBudget,
  MAX_GROUP_DRAWN,
  MAX_GROUP_REPEAT,
  MAX_PAGE_DRAWN,
} from '../group';
import { resolveTokens } from '../color';

const BASE_CTX: ExprContext = {
  bookName: 'Truyện Mẫu',
  chapterTitle: 'Chương 1',
  chapterIndex: 1,
  chapterCount: 10,
  pageIndex: 2,
  pageCount: 5,
  chapterProgress: 0.4,
  bookProgress: 0.5,
  chapterSeed: 42,
  first: false,
  dark: false,
  timeHour: 21,
  timeMinute: 21 * 60,
  dayProgress: (21 * 60) / 1440,
  phase: 'night',
  timeText: '21:05',
  battery: 92,
};

describe('Skin Level 2 engine features', () => {
  it('supports time.text, battery, i, n variables', () => {
    expect(renderTemplate('{time.text} · {battery}%', BASE_CTX)).toBe('21:05 · 92%');
    expect(evaluateExpr('battery', { ...BASE_CTX, battery: null }, 'fallback')).toBe('');
    expect(evaluateExpr('battery', { ...BASE_CTX, battery: 120 }, 'fallback')).toBe('');
    expect(evaluateExpr('i', BASE_CTX, -1)).toBe(-1);
    expect(evaluateExpr('i + n', { ...BASE_CTX, i: 2, n: 9 }, -1)).toBe(11);
  });

  it('evaluates §7.1 numeric and string expression fields with fallbacks', () => {
    expect(unwrapSingleExpr('{first ? 20 : 12}')).toBe('first ? 20 : 12');
    expect(unwrapSingleExpr('{a} {b}')).toBeNull();

    expect(evalNumericField('{first ? 20 : 12}', BASE_CTX, 14)).toBe(12);
    expect(evalNumericField('{first ? 20 : 12}', { ...BASE_CTX, first: true }, 14)).toBe(20);
    expect(evalNumericField('{"not a number"}', BASE_CTX, 14)).toBe(14);
    expect(evalNumericField('{bad(}', BASE_CTX, 14)).toBe(14);

    expect(evalOptionalNumericField('{page.index * 10}', BASE_CTX)).toBe(20);
    expect(evalOptionalNumericField(null, BASE_CTX)).toBeUndefined();
    expect(evalOptionalNumericField('plain', BASE_CTX)).toBeUndefined();

    expect(
      evalStringField("{i == 2 ? 'gold' : 'muted'}", { ...BASE_CTX, i: 2, n: 5 })
    ).toBe('gold');
    expect(evalStringField('realm/{floor(book.progress * 9)}.png', BASE_CTX)).toBe('realm/4.png');
  });

  it('evaluates when.if in matchWhen and palettes', () => {
    expect(
      matchWhen(
        { if: '{page.index > 1 && !dark}' },
        { first: false, dark: false, minute: 600, exprCtx: BASE_CTX }
      )
    ).toBe(true);
    expect(
      matchWhen(
        { if: '{page.index > 1 && dark}' },
        { first: false, dark: false, minute: 600, exprCtx: BASE_CTX }
      )
    ).toBe(false);
    expect(evalBooleanExpr('battery >= 80', BASE_CTX)).toBe(true);

    const tokens = resolveTokens(
      {
        schema: 1,
        id: 'pal_if',
        tokens: { accent: '#111111' },
        palettes: [
          { when: { if: '{battery >= 80}' }, tokens: { accent: '#22aa22' } },
        ],
      },
      { minute: 600, dark: false, exprCtx: BASE_CTX }
    );
    expect(tokens.accent).toBe('#22aa22');
  });

  it('clamps body.firstTop to at most half the normal text height and resolves dynamic rect', () => {
    // pageH=800, top=100, bottom=100 -> normalBodyH=600 -> maxTop = 100 + 300 = 400
    expect(resolveEffectiveBodyTop(800, { top: 100, bottom: 100, left: 24, right: 24 }, 260, true)).toBe(260);
    expect(resolveEffectiveBodyTop(800, { top: 100, bottom: 100, left: 24, right: 24 }, 550, true)).toBe(400);
    expect(resolveEffectiveBodyTop(800, { top: 100, bottom: 100, left: 24, right: 24 }, 260, false)).toBe(100);

    const firstAnchors = getAnchorBoxes(400, 800, { top: 100, bottom: 100, left: 24, right: 24, firstTop: 260 }, true);
    expect(firstAnchors.top.height).toBe(260);
    expect(firstAnchors.body.y).toBe(260);
    expect(firstAnchors.body.height).toBe(440);

    const dynBox = resolveRect(
      firstAnchors.top,
      { left: '{24 + (page.index - 1) * 30}', top: 10, width: 40, height: 20 },
      BASE_CTX
    );
    expect(dynBox).toEqual({ x: 54, y: 10, width: 40, height: 20 });
  });

  it('enforces group repeat and drawn-layer budgets (§6.6)', () => {
    expect(clampGroupRepeat(50)).toBe(MAX_GROUP_REPEAT);
    expect(clampGroupRepeat(0)).toBe(0);
    expect(clampGroupRepeat(-3)).toBe(0);

    const budget = createRenderBudget();
    const gCounter = { drawn: 0 };
    for (let k = 0; k < MAX_GROUP_DRAWN; k++) {
      expect(consumeLayerBudget(budget, [gCounter])).toBe(true);
    }
    expect(consumeLayerBudget(budget, [gCounter])).toBe(false);
    expect(budget.pageDrawn).toBe(MAX_GROUP_DRAWN);

    // Separate group can draw until page limit 512
    const gCounter2 = { drawn: 0 };
    for (let k = 0; k < MAX_PAGE_DRAWN - MAX_GROUP_DRAWN; k++) {
      expect(consumeLayerBudget(budget, [gCounter2])).toBe(true);
    }
    expect(consumeLayerBudget(budget, [gCounter2])).toBe(false);
    expect(budget.pageDrawn).toBe(MAX_PAGE_DRAWN);
  });
});
