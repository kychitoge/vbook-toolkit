import { describe, it, expect } from 'vitest';
import JSZip from 'jszip';

import { ExprContext, SkinJson } from '../types';
import {
  evaluateExpr,
  evaluateNumber,
  evalNumericField,
  evalOptionalNumericField,
  evalStringField,
  evalBooleanExpr,
  renderTemplate,
} from '../expression';
import {
  parseHexColor,
  blendOklab,
  resolveColor,
  relativeLuminance,
  quantizeMinute15,
  resolveTokens,
} from '../color';
import {
  DEFAULT_BODY,
  normalizeBody,
  resolveEffectiveBodyTop,
  getAnchorBoxes,
  resolveRect,
} from '../geometry';
import { parseTimeHHMM, matchTimeRange, matchWhen } from '../when';
import { MAX_GRADIENT_STOPS, resolveGradient } from '../gradient';
import {
  MAX_GROUP_DEPTH,
  MAX_GROUP_CHILDREN,
  MAX_GROUP_REPEAT,
  MAX_GROUP_DRAWN,
  MAX_PAGE_DRAWN,
  createRenderBudget,
  consumeLayerBudget,
  clampGroupRepeat,
} from '../group';
import {
  MAX_ZIP_BYTES,
  MAX_UNPACKED_BYTES,
  RECOMMENDED_ZIP_BYTES,
  normalizeSafePath,
  validateSkinJson,
  loadSkinFromZipBuffer,
} from '../loader';
import {
  TILE_SIZE,
  TEXTURE_SEEDS,
  createRng,
  forEachTilePos,
  buildTileOps,
  isLightPaper,
} from '../textures';
import {
  MIN_WCAG_CONTRAST,
  contrastRatio,
  usesLevel2Features,
  auditSkin,
} from '../audit';

function makeCtx(overrides: Partial<ExprContext> = {}): ExprContext {
  return {
    bookName: 'Dune',
    chapterTitle: 'The Beginning',
    chapterIndex: 3,
    chapterCount: 12,
    pageIndex: 5,
    pageCount: 20,
    chapterProgress: 0.25,
    bookProgress: 0.425,
    chapterSeed: 123456,
    first: false,
    dark: false,
    timeHour: 14,
    timeMinute: 870, // 14:30
    dayProgress: 870 / 1440,
    phase: 'day',
    ...overrides,
  };
}

// ============================================================================
// 1. EXPRESSIONS (§7 & §6.4)
// ============================================================================
describe('QA Contract: Expressions (§7)', () => {
  const ctx = makeCtx();

  describe('Operator precedence and associativity', () => {
    it('evaluates * / % before + -', () => {
      expect(evaluateExpr('1 + 2 * 3', ctx)).toBe(7);
      expect(evaluateExpr('10 - 6 / 2', ctx)).toBe(7);
      expect(evaluateExpr('10 + 7 % 3', ctx)).toBe(11);
      expect(evaluateExpr('2 * 3 + 4 * 5', ctx)).toBe(26);
    });

    it('evaluates comparisons before equality', () => {
      expect(evaluateExpr('1 < 2 == true', ctx)).toBe(true);
      expect(evaluateExpr('3 > 5 != true', ctx)).toBe(true);
    });

    it('evaluates && before ||', () => {
      // If left-to-right without precedence: (true || false) && false => false
      // With && higher precedence than ||: true || (false && false) => true
      expect(evaluateExpr('true || false && false', ctx)).toBe(true);
      expect(evaluateExpr('false && false || true', ctx)).toBe(true);
    });

    it('evaluates unary ! and - with high precedence', () => {
      expect(evaluateExpr('!false && true', ctx)).toBe(true);
      expect(evaluateExpr('-3 + 5', ctx)).toBe(2);
      expect(evaluateExpr('--5', ctx)).toBe(5);
      expect(evaluateExpr('!(1 == 2)', ctx)).toBe(true);
      expect(evaluateExpr('!0', ctx)).toBe(true);
    });

    it('evaluates ternary ?: right-associatively and below ||', () => {
      expect(evaluateExpr('false ? 1 : true ? 2 : 3', ctx)).toBe(2);
      expect(evaluateExpr('1 + 1 == 2 ? 10 : 20', ctx)).toBe(10);
      expect(evaluateExpr('false || true ? "yes" : "no"', ctx)).toBe('yes');
    });

    it('handles deeply nested parentheses', () => {
      expect(evaluateExpr('((1 + 2) * (3 + (4 - 1)))', ctx)).toBe(18);
      expect(evaluateExpr('((((42))))', ctx)).toBe(42);
    });
  });

  describe('Short-circuiting', () => {
    it('short-circuits && when left side is false', () => {
      expect(evaluateExpr('false && (1 / 0 == 0)', ctx, 'ERR')).toBe(false);
    });

    it('short-circuits || when left side is true', () => {
      expect(evaluateExpr('true || (1 / 0 == 0)', ctx, 'ERR')).toBe(true);
    });

    it('short-circuits ternary branches', () => {
      expect(evaluateExpr('true ? 42 : (1 / 0)', ctx, 'ERR')).toBe(42);
      expect(evaluateExpr('false ? (1 / 0) : 99', ctx, 'ERR')).toBe(99);
    });
  });

  describe('Built-in variables and functions', () => {
    it('exposes all §7 variables', () => {
      expect(evaluateExpr('book.name', ctx)).toBe('Dune');
      expect(evaluateExpr('chapter.title', ctx)).toBe('The Beginning');
      expect(evaluateExpr('chapter.index', ctx)).toBe(3);
      expect(evaluateExpr('chapter.count', ctx)).toBe(12);
      expect(evaluateExpr('page.index', ctx)).toBe(5);
      expect(evaluateExpr('page.count', ctx)).toBe(20);
      expect(evaluateExpr('chapter.progress', ctx)).toBe(0.25);
      expect(evaluateExpr('book.progress', ctx)).toBe(0.425);
      expect(evaluateExpr('chapterSeed', ctx)).toBe(123456);
      expect(evaluateExpr('first', ctx)).toBe(false);
      expect(evaluateExpr('dark', ctx)).toBe(false);
      expect(evaluateExpr('time.hour', ctx)).toBe(14);
      expect(evaluateExpr('time.minute', ctx)).toBe(870);
      expect(evaluateExpr('dayProgress', ctx)).toBeCloseTo(870 / 1440, 6);
      expect(evaluateExpr('phase', ctx)).toBe('day');
    });

    it('formats percent, upper, math functions', () => {
      expect(evaluateExpr('percent(book.progress)', ctx)).toBe('42.5%');
      expect(evaluateExpr('upper(book.name)', ctx)).toBe('DUNE');
      expect(evaluateExpr('min(5, 2, 9)', ctx)).toBe(2);
      expect(evaluateExpr('max(5, 2, 9)', ctx)).toBe(9);
      expect(evaluateExpr('clamp(15, 0, 10)', ctx)).toBe(10);
      expect(evaluateExpr('clamp(-3, 0, 10)', ctx)).toBe(0);
      expect(evaluateExpr('lerp(10, 20, 0.25)', ctx)).toBe(12.5);
      expect(evaluateExpr('floor(3.9)', ctx)).toBe(3);
      expect(evaluateExpr('round(3.5)', ctx)).toBe(4);
      expect(evaluateExpr('abs(-7)', ctx)).toBe(7);
      expect(evaluateExpr('sin(0)', ctx)).toBe(0);
    });
  });

  describe('Boundary values: roman, pad, pick, division/modulo by zero', () => {
    it('handles roman(n) boundaries (1..3999 valid, 0/4000/negative empty)', () => {
      expect(evaluateExpr('roman(1)', ctx)).toBe('I');
      expect(evaluateExpr('roman(4)', ctx)).toBe('IV');
      expect(evaluateExpr('roman(9)', ctx)).toBe('IX');
      expect(evaluateExpr('roman(42)', ctx)).toBe('XLII');
      expect(evaluateExpr('roman(1999)', ctx)).toBe('MCMXCIX');
      expect(evaluateExpr('roman(3999)', ctx)).toBe('MMMCMXCIX');
      expect(evaluateExpr('roman(0)', ctx)).toBe('');
      expect(evaluateExpr('roman(4000)', ctx)).toBe('');
      expect(evaluateExpr('roman(-5)', ctx)).toBe('');
    });

    it('handles pad(n, w) with positive and negative inputs', () => {
      expect(evaluateExpr('pad(7, 3)', ctx)).toBe('007');
      expect(evaluateExpr('pad(7, 0)', ctx)).toBe('7');
      expect(evaluateExpr('pad(7, -3)', ctx)).toBe('7');
      const negPad = evaluateExpr('pad(-7, 3)', ctx);
      expect(typeof negPad).toBe('string');
      expect(String(negPad)).not.toContain('0-');
    });

    it('handles pick(i, ...) with zero, positive wrap, negative wrap, and empty choices', () => {
      expect(evaluateExpr("pick(0, 'A', 'B', 'C')", ctx)).toBe('A');
      expect(evaluateExpr("pick(4, 'A', 'B', 'C')", ctx)).toBe('B');
      expect(evaluateExpr("pick(-1, 'A', 'B', 'C')", ctx)).toBe('C');
      expect(evaluateExpr("pick(-3, 'A', 'B', 'C')", ctx)).toBe('A');
      expect(evaluateExpr('pick(0)', ctx)).toBe('');
    });

    it('returns fallback on modulo by zero and division by zero', () => {
      expect(evaluateExpr('10 % 0', ctx, 'FALLBACK')).toBe('FALLBACK');
      expect(evaluateExpr('10 / 0', ctx, 'FALLBACK')).toBe('FALLBACK');
      expect(evaluateNumber('10 / 0', ctx, -1)).toBe(-1);
      expect(evaluateNumber('10 % 0', ctx, -1)).toBe(-1);
    });
  });

  describe('Security & length limits (§7)', () => {
    it('rejects expressions longer than 512 chars and allows exactly 512 chars', () => {
      const ok512 = '1'.padStart(512, ' ');
      expect(evaluateExpr(ok512, ctx, 'FAIL')).toBe(1);

      const tooLong513 = '1'.padStart(513, ' ');
      expect(evaluateExpr(tooLong513, ctx, 'FAIL')).toBe('FAIL');
    });

    it('blocks prototype pollution, global access, member access, and assignment', () => {
      const attacks = [
        'constructor',
        '__proto__',
        'prototype',
        'toString',
        'valueOf',
        'window',
        'globalThis',
        'process',
        'eval("1")',
        'Function("return 1")()',
        'book.name.length',
        'book.name.constructor',
        'page.index = 99',
        'a = 1',
      ];
      for (const expr of attacks) {
        expect(evaluateExpr(expr, ctx, 'BLOCKED')).toBe('BLOCKED');
      }
    });

    it('treats HTML/XSS payloads in string literals as inert plain text', () => {
      const xss = "'<script>alert(1)</script>'";
      expect(evaluateExpr(xss, ctx)).toBe('<script>alert(1)</script>');
    });
  });

  describe('renderTemplate (§6.4)', () => {
    it('renders templates with multiple expressions and preserves braces inside quoted strings', () => {
      expect(renderTemplate('{page.index} / {page.count}', ctx)).toBe('5 / 20');
      expect(renderTemplate("{roman(chapter.index)} · {upper(book.name)}", ctx)).toBe('III · DUNE');
      expect(renderTemplate("Prefix {'a{b}c'} Suffix", ctx)).toBe('Prefix a{b}c Suffix');
      expect(renderTemplate("{'it\\'s {ok}'}", ctx)).toBe("it's {ok}");
    });

    it('does not crash on malformed templates', () => {
      expect(() => renderTemplate('unclosed {page.index', ctx)).not.toThrow();
      expect(() => renderTemplate('bad {1 / 0} end', ctx)).not.toThrow();
      expect(renderTemplate('bad {1 / 0} end', ctx)).toBe('bad  end');
    });
  });
});

// ============================================================================
// 2. COLOR (§5)
// ============================================================================
describe('QA Contract: Colors (§5)', () => {
  it('parses #rrggbb and #rrggbbaa with CSS alpha-last order', () => {
    expect(parseHexColor('#f4efe4')).toEqual({ r: 244, g: 239, b: 228, a: 1 });

    const halfRed = parseHexColor('#ff000080');
    expect(halfRed).not.toBeNull();
    expect(halfRed!.r).toBe(255);
    expect(halfRed!.g).toBe(0);
    expect(halfRed!.b).toBe(0);
    expect(halfRed!.a).toBeCloseTo(128 / 255, 4);

    expect(parseHexColor('#11223300')).toEqual({ r: 17, g: 34, b: 51, a: 0 });
    expect(parseHexColor('#112233ff')).toEqual({ r: 17, g: 34, b: 51, a: 1 });
    expect(parseHexColor('#12345')).toBeNull();
    expect(parseHexColor('not-a-color')).toBeNull();
  });

  it('combines @NN% opacity suffix with #rrggbbaa and token references', () => {
    const tokens = {
      ink: '#2a2420',
      muted: 'ink@55%',
      halfHex: '#ff000080',
    };

    const hexAlpha = resolveColor('#ff000080@50%', tokens);
    expect(hexAlpha).not.toBeNull();
    expect(hexAlpha!.r).toBe(255);
    expect(hexAlpha!.a).toBeCloseTo((128 / 255) * 0.5, 4);

    const mutedHalf = resolveColor('muted@50%', tokens);
    expect(mutedHalf).not.toBeNull();
    expect(mutedHalf!.a).toBeCloseTo(0.55 * 0.5, 4);

    const halfHexScaled = resolveColor('halfHex@50%', tokens);
    expect(halfHexScaled).not.toBeNull();
    expect(halfHexScaled!.a).toBeCloseTo((128 / 255) * 0.5, 4);
  });

  it('follows token indirection up to 4 levels and rejects 5 levels or cycles', () => {
    const tokens = {
      t0: '#112233',
      t1: 't0',
      t2: 't1',
      t3: 't2',
      t4: 't3',
      t5: 't4',
      cycA: 'cycB',
      cycB: 'cycA',
    };

    expect(resolveColor('t4', tokens)).toEqual({ r: 17, g: 34, b: 51, a: 1 });
    expect(resolveColor('t5', tokens)).toBeNull();
    expect(resolveColor('cycA', tokens)).toBeNull();
  });

  it('quantizes timeline clock to 15-minute steps and blends in Oklab', () => {
    expect(quantizeMinute15(0)).toBe(0);
    expect(quantizeMinute15(14)).toBe(0);
    expect(quantizeMinute15(15)).toBe(15);
    expect(quantizeMinute15(607)).toBe(600);
    expect(quantizeMinute15(1439)).toBe(1425);
    expect(quantizeMinute15(-1)).toBe(1425);

    const skin = {
      schema: 1,
      id: 'oklab_test',
      tokens: { background: '#000000', text: '#ffffff' },
      timeline: [
        { at: '06:00', tokens: { background: '#000000' } },
        { at: '08:00', tokens: { background: '#ffffff' } },
      ],
    };

    const at1000 = resolveTokens(skin, { minute: 420, dark: false }); // 07:00
    const at1007 = resolveTokens(skin, { minute: 427, dark: false }); // 07:07 -> quantized to 07:00
    expect(at1007.background).toBe(at1000.background);

    const mid = blendOklab(
      { r: 0, g: 0, b: 0, a: 1 },
      { r: 255, g: 255, b: 255, a: 1 },
      0.5
    );
    expect(mid.r).toBeGreaterThan(0);
    expect(mid.r).toBeLessThan(255);
  });

  it('wraps timeline blending across midnight (e.g., 23:30 -> 00:30)', () => {
    const skin = {
      schema: 1,
      id: 'midnight_wrap',
      tokens: { background: '#000000', text: '#ffffff' },
      timeline: [
        { at: '23:30', tokens: { background: '#000000' } },
        { at: '00:30', tokens: { background: '#ffffff' } },
      ],
    };

    const t2345 = resolveTokens(skin, { minute: 23 * 60 + 45, dark: false }); // 25% of span
    const t0015 = resolveTokens(skin, { minute: 15, dark: false }); // 75% of span

    const c2345 = parseHexColor(t2345.background)!;
    const c0015 = parseHexColor(t0015.background)!;
    expect(c2345).not.toBeNull();
    expect(c0015).not.toBeNull();
    expect(relativeLuminance(c2345)).toBeGreaterThan(0);
    expect(relativeLuminance(c2345)).toBeLessThan(relativeLuminance(c0015));
    expect(relativeLuminance(c0015)).toBeLessThan(1);
  });

  it('snaps colours to black or white in E-ink mode', () => {
    const tokens = { light: '#f4efe4', dark: '#2a2420' };
    expect(resolveColor('light', tokens, 0, true)).toEqual({ r: 255, g: 255, b: 255, a: 1 });
    expect(resolveColor('dark', tokens, 0, true)).toEqual({ r: 0, g: 0, b: 0, a: 1 });
  });

  it('applies resolution order: tokens -> timeline -> matching palettes in order', () => {
    const skin: SkinJson = {
      schema: 1,
      id: 'order_test',
      tokens: { background: '#aaaaaa', text: '#111111', accent: '#ff0000' },
      timeline: [
        { at: '00:00', tokens: { background: '#bbbbbb' } },
        { at: '12:00', tokens: { background: '#bbbbbb' } },
      ],
      palettes: [
        { when: { dark: true }, tokens: { background: '#cccccc', accent: '#00ff00' } },
        { when: { dark: false }, tokens: { background: '#999999' } },
        { when: { dark: true }, tokens: { background: '#dddddd' } },
      ],
    };

    const resolvedDark = resolveTokens(skin, { minute: 600, dark: true });
    expect(resolvedDark.background).toBe('#dddddd');
    expect(resolvedDark.accent).toBe('#00ff00');
    expect(resolvedDark.text).toBe('#111111');
  });
});

// ============================================================================
// 3. GEOMETRY (§4)
// ============================================================================
describe('QA Contract: Geometry (§4)', () => {
  it('uses body defaults 48/40/24/24', () => {
    expect(DEFAULT_BODY).toEqual({ top: 48, bottom: 40, left: 24, right: 24 });
    expect(normalizeBody(undefined)).toEqual({ top: 48, bottom: 40, left: 24, right: 24 });
    expect(normalizeBody({ top: 100 })).toEqual({ top: 100, bottom: 40, left: 24, right: 24 });
  });

  it('computes the four anchor boxes correctly', () => {
    const boxes = getAnchorBoxes(400, 800, { top: 100, bottom: 60, left: 30, right: 20 });
    expect(boxes.page).toEqual({ x: 0, y: 0, width: 400, height: 800 });
    expect(boxes.top).toEqual({ x: 0, y: 0, width: 400, height: 100 });
    expect(boxes.bottom).toEqual({ x: 0, y: 740, width: 400, height: 60 });
    expect(boxes.body).toEqual({ x: 30, y: 100, width: 350, height: 640 });
  });

  it('implements all 5 axis rules for horizontal and vertical axes', () => {
    const anchor = { x: 10, y: 20, width: 200, height: 100 };

    // 1. left + right (width ignored)
    expect(resolveRect(anchor, { left: 10, right: 20, width: 999 })).toEqual({
      x: 20,
      y: 20,
      width: 170,
      height: 100,
    });

    // 2a. left + width
    expect(resolveRect(anchor, { left: 10, width: 50 })).toEqual({
      x: 20,
      y: 20,
      width: 50,
      height: 100,
    });

    // 2b. left only (stretches to right edge)
    expect(resolveRect(anchor, { left: 10 })).toEqual({
      x: 20,
      y: 20,
      width: 190,
      height: 100,
    });

    // 3a. right + width
    expect(resolveRect(anchor, { right: 20, width: 50 })).toEqual({
      x: 140,
      y: 20,
      width: 50,
      height: 100,
    });

    // 3b. right only (stretches to left edge)
    expect(resolveRect(anchor, { right: 20 })).toEqual({
      x: 10,
      y: 20,
      width: 180,
      height: 100,
    });

    // 4. width only (centred)
    expect(resolveRect(anchor, { width: 50, height: 40 })).toEqual({
      x: 85,
      y: 50,
      width: 50,
      height: 40,
    });

    // 5. nothing (fills axis)
    expect(resolveRect(anchor, {})).toEqual(anchor);

    // Vertical: top + bottom (height ignored), top only, bottom + height
    expect(resolveRect(anchor, { top: 10, bottom: 15, height: 999 })).toEqual({
      x: 10,
      y: 30,
      width: 200,
      height: 75,
    });
    expect(resolveRect(anchor, { top: 10 })).toEqual({
      x: 10,
      y: 30,
      width: 200,
      height: 90,
    });
    expect(resolveRect(anchor, { bottom: 15, height: 30 })).toEqual({
      x: 10,
      y: 75,
      width: 200,
      height: 30,
    });
  });

  it('handles width=0 and negative rect offsets', () => {
    const body = { x: 30, y: 100, width: 340, height: 640 };

    // Spec §4 idiom: paper behind the text
    expect(resolveRect(body, { left: -14, right: -14, top: -12, bottom: -12 })).toEqual({
      x: 16,
      y: 88,
      width: 368,
      height: 664,
    });

    // Explicit width: 0 must not be treated as omitted/falsy
    expect(resolveRect(body, { left: 10, width: 0 })).toEqual({
      x: 40,
      y: 100,
      width: 0,
      height: 640,
    });

    // Overlapping left + right clamps to 0
    expect(resolveRect({ x: 0, y: 0, width: 100, height: 100 }, { left: 70, right: 70 }).width).toBe(0);
  });
});

// ============================================================================
// 4. WHEN (§6)
// ============================================================================
describe('QA Contract: When conditions (§6)', () => {
  it('matches pages first/other', () => {
    expect(matchWhen({ pages: 'first' }, { first: true, dark: false, minute: 600 })).toBe(true);
    expect(matchWhen({ pages: 'first' }, { first: false, dark: false, minute: 600 })).toBe(false);
    expect(matchWhen({ pages: 'other' }, { first: false, dark: false, minute: 600 })).toBe(true);
    expect(matchWhen({ pages: 'other' }, { first: true, dark: false, minute: 600 })).toBe(false);
  });

  it('matches dark true/false', () => {
    expect(matchWhen({ dark: true }, { first: false, dark: true, minute: 600 })).toBe(true);
    expect(matchWhen({ dark: true }, { first: false, dark: false, minute: 600 })).toBe(false);
    expect(matchWhen({ dark: false }, { first: false, dark: false, minute: 600 })).toBe(true);
    expect(matchWhen({ dark: false }, { first: false, dark: true, minute: 600 })).toBe(false);
  });

  it('handles time wrap around midnight (20:00-05:30) and exact boundaries at 05:30 and 20:00', () => {
    // 20:00 = 1200, 05:30 = 330
    expect(parseTimeHHMM('20:00')).toBe(1200);
    expect(parseTimeHHMM('05:30')).toBe(330);

    // Night range 20:00-05:30
    expect(matchTimeRange('20:00-05:30', 1200)).toBe(true); // 20:00
    expect(matchTimeRange('20:00-05:30', 1439)).toBe(true); // 23:59
    expect(matchTimeRange('20:00-05:30', 0)).toBe(true); // 00:00
    expect(matchTimeRange('20:00-05:30', 329)).toBe(true); // 05:29
    expect(matchTimeRange('20:00-05:30', 330)).toBe(false); // 05:30 (exclusive end)
    expect(matchTimeRange('20:00-05:30', 1199)).toBe(false); // 19:59

    // Day range 05:30-20:00 (complementary as in §12 minimal skin)
    expect(matchTimeRange('05:30-20:00', 330)).toBe(true); // 05:30
    expect(matchTimeRange('05:30-20:00', 1199)).toBe(true); // 19:59
    expect(matchTimeRange('05:30-20:00', 1200)).toBe(false); // 20:00
  });

  it('returns false for time conditions when clock is unavailable (minute === null)', () => {
    expect(matchTimeRange('00:00-23:59', null)).toBe(false);
    expect(matchWhen({ time: '00:00-23:59' }, { first: true, dark: false, minute: null })).toBe(false);
  });
});

// ============================================================================
// 5. LOADER & VALIDATION (§2, §3, §12)
// ============================================================================
describe('QA Contract: Loader & Validation (§2, §3, §12)', () => {
  it('rejects path traversal, backslashes, drive letters, colons, and absolute paths', () => {
    expect(normalizeSafePath('../secret.png')).toBeNull();
    expect(normalizeSafePath('images/../../secret.png')).toBeNull();
    expect(normalizeSafePath('images\\icon.png')).toBeNull();
    expect(normalizeSafePath('C:\\skin\\icon.png')).toBeNull();
    expect(normalizeSafePath('C:icon.png')).toBeNull();
    expect(normalizeSafePath('foo:bar.png')).toBeNull();
    expect(normalizeSafePath('/abs/path.png')).toBeNull();

    expect(normalizeSafePath('images/icon.png')).toBe('images/icon.png');
    expect(normalizeSafePath('./images/icon.png')).toBe('images/icon.png');
  });

  it('validates id regex [A-Za-z0-9_-]{1,64}', () => {
    const badIds = ['', 'a'.repeat(65), 'my skin', 'my.skin', 'bad/id', 'bad:id'];
    for (const id of badIds) {
      const res = validateSkinJson({ schema: 1, id });
      expect(res.ok).toBe(false);
    }

    expect(validateSkinJson({ schema: 1, id: 'a' }).ok).toBe(true);
    expect(validateSkinJson({ schema: 1, id: 'A'.repeat(64) }).ok).toBe(true);
    expect(validateSkinJson({ schema: 1, id: 'my_skin-01' }).ok).toBe(true);
  });

  it('skips unknown layer types with warning and warns on frame layers', () => {
    const res = validateSkinJson({
      schema: 1,
      id: 'layer_warnings',
      layers: [
        { type: 'video', src: 'x.mp4' },
        { type: 'frame', src: 'f.png' },
        { type: 'text', value: 'Hello' },
      ],
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.warnings.length).toBeGreaterThanOrEqual(2);
    }
  });

  it('warns when imageSet count > 128', () => {
    const res = validateSkinJson({
      schema: 1,
      id: 'big_set',
      imageSets: {
        moon: { pattern: 'moon/m-{i}.png', count: 129 },
      },
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.warnings.length).toBeGreaterThanOrEqual(1);
    }
  });

  it('validates the §12 minimal skin cleanly', () => {
    const minimalSkin = {
      schema: 1,
      minApp: 1,
      id: 'template',
      version: 1,
      name: { en: 'Template', vi: 'Mẫu' },
      description: {
        en: 'A calm paper page with a title header and a progress footer.',
        vi: 'Trang giấy dịu, tiêu đề trên, tiến độ dưới.',
      },
      author: 'vBook',
      preview: 'preview.jpg',
      tokens: {
        background: '#f4efe4',
        text: '#2a2420',
        ink: '#2a2420',
        accent: '#a0522d',
        paper: 'background',
        muted: 'ink@55%',
        faint: 'ink@14%',
      },
      timeline: [
        { at: '00:00', tokens: { background: '#1c1916', text: '#e6dccb', ink: '#e6dccb', accent: '#d98a5c' } },
        { at: '05:15', tokens: { background: '#1c1916', text: '#e6dccb', ink: '#e6dccb', accent: '#d98a5c' } },
        { at: '05:30', tokens: { background: '#f4efe4', text: '#2a2420', ink: '#2a2420', accent: '#a0522d' } },
        { at: '19:45', tokens: { background: '#f1e6d2', text: '#2a2420', ink: '#2a2420', accent: '#a0522d' } },
        { at: '20:00', tokens: { background: '#1c1916', text: '#e6dccb', ink: '#e6dccb', accent: '#d98a5c' } },
      ],
      palettes: [
        { when: { dark: true }, tokens: { background: '#1c1916', text: '#e6dccb', ink: '#e6dccb', accent: '#d98a5c' } },
      ],
      body: { top: 100, bottom: 64, left: 30, right: 30 },
      layers: [
        { type: 'texture', texture: 'paper', anchor: 'page', rect: {}, opacity: 0.35, z: -2, when: { dark: false, time: '05:30-20:00' } },
        { type: 'texture', texture: 'paper', anchor: 'page', rect: {}, opacity: 0.12, z: -2, when: { time: '20:00-05:30' } },
        { type: 'text', value: '{upper(book.name)}', anchor: 'top', rect: { left: 28, right: 28, top: 22, height: 14 }, size: 8.5, color: 'accent', letterSpacing: 2, font: 'serif' },
        { type: 'text', value: '{chapter.title}', anchor: 'top', rect: { left: 28, right: 28, top: 40, height: 26 }, size: 16, color: 'ink', weight: 600 },
        { type: 'shape', anchor: 'top', rect: { left: 28, top: 74, width: 48, height: 2 }, fill: 'accent', z: 1 },
        { type: 'shape', anchor: 'bottom', rect: { left: 30, right: 30, top: 16, height: 1.5 }, fill: 'faint', z: 1 },
        { type: 'shape', anchor: 'bottom', rect: { left: 30, right: 30, top: 16, height: 1.5 }, fill: 'accent', progress: 'chapter.progress', z: 1 },
        { type: 'text', value: '{page.index} / {page.count}', anchor: 'bottom', rect: { top: 28, width: 120, height: 18 }, size: 11, color: 'ink', align: 'center' },
        { type: 'text', value: '{percent(book.progress)}', anchor: 'bottom', rect: { right: 30, top: 30, width: 90, height: 14 }, size: 9, color: 'muted', align: 'end' },
      ],
    };

    const res = validateSkinJson(minimalSkin);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.warnings).toEqual([]);
    }
  });

  it('rejects zip missing skin.json', async () => {
    const zip = new JSZip();
    zip.file('readme.txt', 'hello');
    const buf = await zip.generateAsync({ type: 'uint8array' });
    const res = await loadSkinFromZipBuffer(buf);
    expect(res.ok).toBe(false);
  });

  it('rejects zip with 2 top-level folders', async () => {
    const zip = new JSZip();
    zip.file('skinA/skin.json', JSON.stringify({ schema: 1, id: 'a' }));
    zip.file('skinB/extra.txt', 'hi');
    const buf = await zip.generateAsync({ type: 'uint8array' });
    const res = await loadSkinFromZipBuffer(buf);
    expect(res.ok).toBe(false);
  });

  it('warns when zip exceeds 150 KB recommended size and rejects > 32 MB', async () => {
    const zip = new JSZip();
    zip.file('skin.json', JSON.stringify({ schema: 1, id: 'size_test' }));
    const buf = await zip.generateAsync({ type: 'uint8array' });

    const warnRes = await loadSkinFromZipBuffer(buf, RECOMMENDED_ZIP_BYTES + 1);
    expect(warnRes.ok).toBe(true);
    if (warnRes.ok) {
      expect(warnRes.warnings.length).toBeGreaterThanOrEqual(1);
    }

    const tooBigRes = await loadSkinFromZipBuffer(buf, MAX_ZIP_BYTES + 1);
    expect(tooBigRes.ok).toBe(false);
  });

  it('rejects zip bombs with declared uncompressedSize > 128 MB', { timeout: 15000 }, async () => {
    // Create a valid compressed zip with a 129 MB zero-filled entry (compresses to ~130 KB)
    const zip = new JSZip();
    zip.file('skin.json', JSON.stringify({ schema: 1, id: 'bomb_test' }));
    zip.file('bomb.bin', new Uint8Array(MAX_UNPACKED_BYTES + 1024 * 1024));
    const buf = await zip.generateAsync({
      type: 'uint8array',
      compression: 'DEFLATE',
      compressionOptions: { level: 9 },
    });

    expect(buf.byteLength).toBeLessThan(MAX_ZIP_BYTES);
    const res = await loadSkinFromZipBuffer(buf);
    expect(res.ok).toBe(false);
  });
});

// ============================================================================
// 6. PROCEDURAL TEXTURES
// ============================================================================
describe('QA Contract: Procedural Textures', () => {
  it('uses exact Mulberry32 seeds (paper=7, do=8, linen=9, aged=10)', () => {
    expect(TEXTURE_SEEDS).toEqual({ paper: 7, do: 8, linen: 9, aged: 10 });

    const r1 = createRng(7);
    const r2 = createRng(7);
    for (let i = 0; i < 10; i++) {
      const v1 = r1.next();
      const v2 = r2.next();
      expect(v1).toBe(v2);
      expect(v1).toBeGreaterThanOrEqual(0);
      expect(v1).toBeLessThan(1);
    }
    // First Mulberry32 output for seed 7:
    // s = (7 + 0x6d2b79f5) | 0; t = imul(s ^ (s>>>15), 1|s); t = (t + imul(t ^ (t>>>7), 61|t)) ^ t; ((t ^ (t>>>14)) >>> 0) / 4294967296
    let s = (7 + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    const expectedFirst = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    expect(createRng(7).next()).toBe(expectedFirst);
  });

  it('produces exact op counts and order for paper, do, linen, aged', () => {
    const paperOps = buildTileOps('paper');
    expect(paperOps.length).toBe(26 + 5000);
    expect(paperOps.slice(0, 26).every((o) => o.kind === 'blotch')).toBe(true);
    expect(paperOps.slice(26).every((o) => o.kind === 'speckle')).toBe(true);

    const doOps = buildTileOps('do');
    expect(doOps.length).toBe(22 + 3500 + 170);
    expect(doOps.slice(0, 22).every((o) => o.kind === 'blotch')).toBe(true);
    expect(doOps.slice(22, 22 + 3500).every((o) => o.kind === 'speckle')).toBe(true);
    expect(doOps.slice(22 + 3500).every((o) => o.kind === 'fiber')).toBe(true);

    // linen: 12 blotches, then 72*2=144 rects (step 2.5 over 0..<180), then 900 speckles
    const linenOps = buildTileOps('linen');
    expect(linenOps.length).toBe(12 + 144 + 900);
    expect(linenOps.slice(0, 12).every((o) => o.kind === 'blotch')).toBe(true);
    expect(linenOps.slice(12, 12 + 144).every((o) => o.kind === 'rect')).toBe(true);
    expect(linenOps.slice(12 + 144).every((o) => o.kind === 'speckle')).toBe(true);

    // aged: 30 blotches, 4000 speckles, 14 small blotches
    const agedOps = buildTileOps('aged');
    expect(agedOps.length).toBe(30 + 4000 + 14);
    expect(agedOps.slice(0, 30).every((o) => o.kind === 'blotch')).toBe(true);
    expect(agedOps.slice(30, 30 + 4000).every((o) => o.kind === 'speckle')).toBe(true);
    expect(agedOps.slice(30 + 4000).every((o) => o.kind === 'blotch')).toBe(true);
  });

  it('applies seamless 3x3 wrapping in forEachTilePos', () => {
    expect(TILE_SIZE).toBe(180);

    const cornerPositions: Array<[number, number]> = [];
    forEachTilePos(2, 2, 10, (nx, ny) => cornerPositions.push([nx, ny]));
    expect(cornerPositions).toEqual([
      [2, 2],
      [2, 182],
      [182, 2],
      [182, 182],
    ]);

    const centerPositions: Array<[number, number]> = [];
    forEachTilePos(90, 90, 10, (nx, ny) => centerPositions.push([nx, ny]));
    expect(centerPositions).toEqual([[90, 90]]);
  });

  it('uses luminance threshold > 0.4 for light vs dark paper ink selection', () => {
    expect(isLightPaper({ r: 255, g: 255, b: 255, a: 1 })).toBe(true);
    expect(isLightPaper({ r: 0, g: 0, b: 0, a: 1 })).toBe(false);
    // #aaaaaa has relative luminance ~0.402 (> 0.4), #a9a9a9 has ~0.397 (<= 0.4)
    expect(isLightPaper({ r: 170, g: 170, b: 170, a: 1 })).toBe(true);
    expect(isLightPaper({ r: 169, g: 169, b: 169, a: 1 })).toBe(false);
  });
});

// ============================================================================
// 7. LEVEL 2: minApp, GROUP VALIDATION & DYNAMIC IMAGE SRC (§3, §6.6, §7.1)
// ============================================================================
describe('QA Contract: Level 2 minApp & Loader Validation (§3, §6.6)', () => {
  it('accepts minApp 1, 2, or omitted; rejects 3, 0, -1, 1.5, "2", NaN', () => {
    expect(validateSkinJson({ schema: 1, id: 'm_default' }).ok).toBe(true);
    expect(validateSkinJson({ schema: 1, minApp: 1, id: 'm1' }).ok).toBe(true);
    expect(validateSkinJson({ schema: 1, minApp: 2, id: 'm2' }).ok).toBe(true);

    const invalidMinApps: unknown[] = [3, 0, -1, 1.5, '2', Number.NaN, null, true];
    for (const minApp of invalidMinApps) {
      const res = validateSkinJson({ schema: 1, minApp, id: 'm_bad' });
      expect(res.ok).toBe(false);
    }
  });

  it('accepts group layers cleanly without unknown-type warnings', () => {
    const res = validateSkinJson({
      schema: 1,
      minApp: 2,
      id: 'group_valid',
      layers: [
        {
          type: 'group',
          repeat: 3,
          layers: [
            { type: 'shape', shape: 'circle', fill: '#ff0000' },
            { type: 'text', value: '{i}' },
          ],
        },
      ],
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.warnings).toEqual([]);
    }
  });

  it('warns when group nesting exceeds depth 4, but allows depth 4', () => {
    const makeNestedGroup = (depth: number): Record<string, unknown> => {
      if (depth <= 1) {
        return { type: 'group', layers: [{ type: 'shape', fill: '#000000' }] };
      }
      return { type: 'group', layers: [makeNestedGroup(depth - 1)] };
    };

    const ok4 = validateSkinJson({
      schema: 1,
      minApp: 2,
      id: 'depth_4',
      layers: [makeNestedGroup(4)],
    });
    expect(ok4.ok).toBe(true);
    if (ok4.ok) {
      expect(ok4.warnings).toEqual([]);
    }

    const warn5 = validateSkinJson({
      schema: 1,
      minApp: 2,
      id: 'depth_5',
      layers: [makeNestedGroup(5)],
    });
    expect(warn5.ok).toBe(true);
    if (warn5.ok) {
      expect(warn5.warnings.length).toBeGreaterThanOrEqual(1);
    }
  });

  it('warns when a group has > 64 children, but allows exactly 64', () => {
    const child = { type: 'shape', fill: '#000000' };

    const ok64 = validateSkinJson({
      schema: 1,
      minApp: 2,
      id: 'children_64',
      layers: [{ type: 'group', layers: Array.from({ length: 64 }, () => ({ ...child })) }],
    });
    expect(ok64.ok).toBe(true);
    if (ok64.ok) {
      expect(ok64.warnings).toEqual([]);
    }

    const warn65 = validateSkinJson({
      schema: 1,
      minApp: 2,
      id: 'children_65',
      layers: [{ type: 'group', layers: Array.from({ length: 65 }, () => ({ ...child })) }],
    });
    expect(warn65.ok).toBe(true);
    if (warn65.ok) {
      expect(warn65.warnings.length).toBeGreaterThanOrEqual(1);
    }
  });

  it('does NOT falsely warn on dynamic image.src with ternary colon inside {...}', () => {
    const res = validateSkinJson({
      schema: 1,
      minApp: 2,
      id: 'dynamic_src',
      layers: [
        { type: 'image', src: "{dark ? 'images/night.png' : 'images/day.png'}" },
        { type: 'image', src: "cards/card-{i == 0 ? 'a' : 'b'}.png" },
      ],
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.warnings).toEqual([]);
    }

    // Static unsafe paths with colon or traversal must still warn
    const badStatic = validateSkinJson({
      schema: 1,
      minApp: 2,
      id: 'static_bad_src',
      layers: [
        { type: 'image', src: 'C:evil.png' },
        { type: 'image', src: '../escape.png' },
      ],
    });
    expect(badStatic.ok).toBe(true);
    if (badStatic.ok) {
      expect(badStatic.warnings.length).toBeGreaterThanOrEqual(2);
    }
  });
});

// ============================================================================
// 8. CSS GRADIENTS (§6.2)
// ============================================================================
describe('QA Contract: shape.gradient (§6.2)', () => {
  const tokens: Record<string, string> = {
    background: '#f4efe4',
    paper: 'background',
    sky: '#87ceeb',
    fog: '#ddeeff',
    glow: '#ffcc00',
    ink: '#2a2420',
  };

  describe('Valid linear-gradient syntax', () => {
    it('supports deg, turn, rad, grad, negative angles, and default direction', () => {
      const cases = [
        'linear-gradient(0deg, sky, paper)',
        'linear-gradient(135deg, sky, fog@60% 45%, paper)',
        'linear-gradient(-45deg, #ff0000, #0000ff)',
        'linear-gradient(0.25turn, sky 0%, paper 100%)',
        'linear-gradient(-0.5turn, sky, paper)',
        'linear-gradient(1.57rad, sky, paper)',
        'linear-gradient(100grad, sky, paper)',
        'linear-gradient(sky, paper)', // default 180deg
      ];
      for (const g of cases) {
        const out = resolveGradient(g, tokens);
        expect(out, `Expected valid gradient: ${g}`).not.toBeNull();
        expect(out!.startsWith('linear-gradient(')).toBe(true);
      }
    });

    it('supports side and corner directions (to right, to bottom left, etc.)', () => {
      const dirs = [
        'to top',
        'to bottom',
        'to left',
        'to right',
        'to bottom left',
        'to left bottom',
        'to top right',
        'to right top',
      ];
      for (const d of dirs) {
        const out = resolveGradient(`linear-gradient(${d}, sky, paper)`, tokens);
        expect(out, `Expected valid direction: ${d}`).not.toBeNull();
      }
    });

    it('resolves skin tokens, #rrggbb, #rrggbbaa, @NN%, transparent, and up to 16 stops', () => {
      const mixed = resolveGradient(
        'linear-gradient(90deg, #112233 0%, #44556680 25%, #ffffff@16% 50%, fog@60% 75%, transparent 100%)',
        tokens
      );
      expect(mixed).not.toBeNull();
      expect(mixed!).toContain('transparent');

      // Exactly 16 stops allowed
      expect(MAX_GRADIENT_STOPS).toBe(16);
      const stops16 = Array.from({ length: 16 }, (_, idx) => (idx % 2 === 0 ? 'sky' : 'paper')).join(', ');
      expect(resolveGradient(`linear-gradient(180deg, ${stops16})`, tokens)).not.toBeNull();
    });
  });

  describe('Valid radial-gradient syntax', () => {
    it('supports circle/ellipse, all 4 extents, and percentage/keyword positions', () => {
      const cases = [
        'radial-gradient(circle at 80% 8%, glow, transparent 35%)',
        'radial-gradient(ellipse at 70% 20%, sky, paper)',
        'radial-gradient(circle closest-side at top right, glow, transparent)',
        'radial-gradient(ellipse farthest-side at bottom left, sky, paper)',
        'radial-gradient(circle farthest-corner at center, glow, paper)',
        'radial-gradient(closest-corner at 50% 50%, glow, paper)',
        'radial-gradient(at top right, glow, paper)',
        'radial-gradient(circle, glow, paper)',
        'radial-gradient(glow, transparent)',
      ];
      for (const g of cases) {
        const out = resolveGradient(g, tokens);
        expect(out, `Expected valid radial gradient: ${g}`).not.toBeNull();
        expect(out!.startsWith('radial-gradient(')).toBe(true);
      }
    });
  });

  describe('Rejections & Security', () => {
    it('rejects repeating-*, conic-gradient, px lengths, stop count out of bounds', () => {
      const rejected = [
        'repeating-linear-gradient(90deg, sky, paper)',
        'repeating-radial-gradient(circle, sky, paper)',
        'conic-gradient(sky, paper)',
        'linear-gradient(90deg, sky 10px, paper 50px)',
        'linear-gradient(90deg, sky 10dp, paper)',
        'radial-gradient(circle 50px at 50% 50%, sky, paper)',
        'radial-gradient(circle at 10px 20px, sky, paper)',
        'linear-gradient(90deg, sky)', // < 2 stops
        'linear-gradient(sky)', // < 2 stops
        'radial-gradient(circle, sky)', // < 2 stops
        `linear-gradient(90deg, ${Array.from({ length: 17 }, () => 'sky').join(', ')})`, // > 16 stops
      ];
      for (const g of rejected) {
        expect(resolveGradient(g, tokens), `Expected rejection: ${g}`).toBeNull();
      }
    });

    it('rejects contradictory/invalid sides, unknown tokens, and malformed headers', () => {
      const rejected = [
        'linear-gradient(to left right, sky, paper)',
        'linear-gradient(to top bottom, sky, paper)',
        'linear-gradient(to left left, sky, paper)',
        'linear-gradient(to center, sky, paper)',
        'linear-gradient(to top left right, sky, paper)',
        'linear-gradient(90deg, unknown_token, paper)',
        'radial-gradient(circle at left right, sky, paper)',
        'radial-gradient(circle at top bottom, sky, paper)',
        'radial-gradient(square at center, sky, paper)',
        'linear-gradient(90px, sky, paper)',
        '',
        '   ',
      ];
      for (const g of rejected) {
        expect(resolveGradient(g, tokens), `Expected rejection: ${g}`).toBeNull();
      }
      expect(resolveGradient(undefined, tokens)).toBeNull();
    });

    it('blocks CSS injection payloads', () => {
      const payloads = [
        'linear-gradient(90deg, sky, paper); background: red',
        'linear-gradient(90deg, url(javascript:alert(1)), paper)',
        'url(javascript:alert(1))',
        'expression(alert(1))',
        'linear-gradient(90deg, sky, paper) } body { background: red',
        'linear-gradient(90deg, sky, paper)\nbackground: red',
        'linear-gradient(90deg, sky\\, paper)',
        'linear-gradient(90deg, var(--evil), paper)',
        'linear-gradient(90deg, rgb(255, 0, 0), paper)',
        'linear-gradient(90deg, sky, paper,)',
        'linear-gradient(, sky, paper)',
        'linear-gradient(90deg, sky 50%%, paper)',
      ];
      for (const p of payloads) {
        expect(resolveGradient(p, tokens), `Expected injection blocked: ${p}`).toBeNull();
      }
    });

    it('returns null in E-ink mode even for valid gradients', () => {
      expect(resolveGradient('linear-gradient(135deg, sky, paper)', tokens, true)).toBeNull();
      expect(resolveGradient('radial-gradient(circle at 80% 8%, glow, transparent 35%)', tokens, true)).toBeNull();
    });
  });
});

// ============================================================================
// 9. body.firstTop (§3)
// ============================================================================
describe('QA Contract: body.firstTop (§3)', () => {
  const body = { top: 100, bottom: 100, left: 30, right: 20, firstTop: 220 };

  it('ignores firstTop on normal pages (isFirstPage: false)', () => {
    const boxes = getAnchorBoxes(400, 800, body, false);
    expect(boxes.top).toEqual({ x: 0, y: 0, width: 400, height: 100 });
    expect(boxes.body).toEqual({ x: 30, y: 100, width: 350, height: 600 });
    expect(boxes.bottom).toEqual({ x: 0, y: 700, width: 400, height: 100 });
  });

  it('applies firstTop on opening page (isFirstPage: true) and updates both top and body anchors', () => {
    const boxes = getAnchorBoxes(400, 800, body, true);
    expect(boxes.top).toEqual({ x: 0, y: 0, width: 400, height: 220 });
    expect(boxes.body).toEqual({ x: 30, y: 220, width: 350, height: 480 });
    expect(boxes.bottom).toEqual({ x: 0, y: 700, width: 400, height: 100 });
    expect(boxes.page).toEqual({ x: 0, y: 0, width: 400, height: 800 });
  });

  it('clamps firstTop so opening page keeps at least half the normal text height', () => {
    // pageH=800, top=100, bottom=100 -> normalBodyH=600 -> half=300 -> max firstTop = 400
    const extreme = { top: 100, bottom: 100, left: 30, right: 30, firstTop: 650 };
    const boxes = getAnchorBoxes(400, 800, extreme, true);
    expect(boxes.top.height).toBe(400);
    expect(boxes.body.y).toBe(400);
    expect(boxes.body.height).toBe(300);
    expect(boxes.body.height).toBeGreaterThanOrEqual(600 / 2);

    // Direct helper check with invalid/negative values
    const norm = normalizeBody({ top: 100, bottom: 100, left: 30, right: 30 });
    expect(resolveEffectiveBodyTop(800, norm, -50, true)).toBe(0);
    expect(resolveEffectiveBodyTop(800, norm, 50, true)).toBe(50);
    expect(resolveEffectiveBodyTop(800, norm, undefined, true)).toBe(100);
    expect(resolveEffectiveBodyTop(800, norm, Number.NaN, true)).toBe(100);
    // Degenerate short page where top + bottom >= pageH (normalBodyH = 0)
    expect(resolveEffectiveBodyTop(150, norm, 300, true)).toBe(100);
  });
});

// ============================================================================
// 10. when.if (§6)
// ============================================================================
describe('QA Contract: when.if (§6)', () => {
  it('evaluates both {expr} and bare expr and combines with pages/dark/time', () => {
    const exprCtx = makeCtx({ pageIndex: 3, dark: false, first: false });

    expect(
      matchWhen({ if: '{page.index > 1 && !dark}' }, { first: false, dark: false, minute: 600, exprCtx })
    ).toBe(true);
    expect(
      matchWhen({ if: 'page.index > 1 && !dark' }, { first: false, dark: false, minute: 600, exprCtx })
    ).toBe(true);
    expect(
      matchWhen({ if: '{page.index > 10}' }, { first: false, dark: false, minute: 600, exprCtx })
    ).toBe(false);

    // Combined AND semantics: all must hold
    expect(
      matchWhen(
        { pages: 'other', dark: false, time: '08:00-18:00', if: '{page.index == 3}' },
        { first: false, dark: false, minute: 600, exprCtx }
      )
    ).toBe(true);
    expect(
      matchWhen(
        { pages: 'first', dark: false, time: '08:00-18:00', if: '{page.index == 3}' },
        { first: false, dark: false, minute: 600, exprCtx }
      )
    ).toBe(false);
    expect(
      matchWhen(
        { pages: 'other', dark: false, time: '20:00-23:00', if: '{page.index == 3}' },
        { first: false, dark: false, minute: 600, exprCtx }
      )
    ).toBe(false);
  });

  it('returns false on syntax error, unknown variable, or missing exprCtx', () => {
    const exprCtx = makeCtx();
    expect(evalBooleanExpr('{1 + * 2}', exprCtx)).toBe(false);
    expect(evalBooleanExpr('{unknownVar}', exprCtx)).toBe(false);
    expect(evalBooleanExpr('{1 / 0}', exprCtx)).toBe(false);
    expect(evalBooleanExpr('', exprCtx)).toBe(false);

    expect(
      matchWhen({ if: '{page.index > 0}' }, { first: false, dark: false, minute: 600 })
    ).toBe(false);
  });

  it('works in palettes when exprCtx is provided', () => {
    const skin: SkinJson = {
      schema: 1,
      minApp: 2,
      id: 'palette_if',
      tokens: { background: '#ffffff', text: '#000000' },
      palettes: [
        { when: { if: '{chapter.index >= 5}' }, tokens: { background: '#112233' } },
      ],
    };

    const ch3 = resolveTokens(skin, {
      minute: 600,
      dark: false,
      exprCtx: makeCtx({ chapterIndex: 3 }),
    });
    expect(ch3.background).toBe('#ffffff');

    const ch5 = resolveTokens(skin, {
      minute: 600,
      dark: false,
      exprCtx: makeCtx({ chapterIndex: 5 }),
    });
    expect(ch5.background).toBe('#112233');

    // Without exprCtx, palette with when.if does not match
    const noCtx = resolveTokens(skin, { minute: 600, dark: false });
    expect(noCtx.background).toBe('#ffffff');
  });
});

// ============================================================================
// 11. LEVEL 2 VARIABLES (§7) & VALUES AS EXPRESSIONS (§7.1)
// ============================================================================
describe('QA Contract: Level 2 Variables (§7) & Values as Expressions (§7.1)', () => {
  it('supports time.text, battery (0..100 or empty), and group variables i / n', () => {
    const ctx = makeCtx({ timeText: '21:05', battery: 82, i: 2, n: 9 });
    expect(evaluateExpr('time.text', ctx)).toBe('21:05');
    expect(evaluateExpr('battery', ctx)).toBe(82);
    expect(evaluateExpr('i', ctx)).toBe(2);
    expect(evaluateExpr('n', ctx)).toBe(9);

    // time.text falls back to HH:mm formatted from timeMinute when omitted
    const ctxDerivedTime = makeCtx({ timeMinute: 9 * 60 + 5, timeText: undefined });
    expect(evaluateExpr('time.text', ctxDerivedTime)).toBe('09:05');

    // battery boundaries
    expect(evaluateExpr('battery', makeCtx({ battery: 0 }))).toBe(0);
    expect(evaluateExpr('battery', makeCtx({ battery: 100 }))).toBe(100);
    expect(evaluateExpr('battery', makeCtx({ battery: null }))).toBe('');
    expect(evaluateExpr('battery', makeCtx({ battery: undefined }))).toBe('');
    expect(evaluateExpr('battery', makeCtx({ battery: -1 }))).toBe('');
    expect(evaluateExpr('battery', makeCtx({ battery: 101 }))).toBe('');

    // i and n outside a group error / fall back
    const outsideGroup = makeCtx({ i: undefined, n: undefined });
    expect(evaluateExpr('i', outsideGroup, 'ERR')).toBe('ERR');
    expect(evaluateExpr('n', outsideGroup, 'ERR')).toBe('ERR');
    expect(renderTemplate('idx={i}', outsideGroup)).toBe('idx=');
  });

  it('evaluates evalNumericField and evalOptionalNumericField with fallbacks', () => {
    const ctx = makeCtx({ first: true, dark: false, pageIndex: 4 });

    expect(evalNumericField(16, ctx, 12)).toBe(16);
    expect(evalNumericField('{first ? 20 : 12}', ctx, 10)).toBe(20);
    expect(evalNumericField('  {24 + (page.index - 1) % 5 * 30}  ', ctx, 0)).toBe(114);

    // Fallbacks: bad syntax, non-numeric result, div-by-zero, bare string without braces, multiple exprs
    expect(evalNumericField("{'hello'}", ctx, 99)).toBe(99);
    expect(evalNumericField('{true}', ctx, 99)).toBe(99);
    expect(evalNumericField('{1 / 0}', ctx, 99)).toBe(99);
    expect(evalNumericField('{bad + * syntax}', ctx, 99)).toBe(99);
    expect(evalNumericField('42', ctx, 99)).toBe(99);
    expect(evalNumericField('{1}{2}', ctx, 99)).toBe(99);
    expect(evalNumericField(Number.NaN, ctx, 99)).toBe(99);

    expect(evalOptionalNumericField(undefined, ctx)).toBeUndefined();
    expect(evalOptionalNumericField(null, ctx)).toBeUndefined();
    expect(evalOptionalNumericField('{page.index * 10}', ctx)).toBe(40);
    expect(evalOptionalNumericField("{'hello'}", ctx)).toBeUndefined();
    expect(evalOptionalNumericField('40', ctx)).toBeUndefined();
  });

  it('resolves rect edges written as {…} expressions and ignores invalid edges', () => {
    const anchor = { x: 0, y: 0, width: 400, height: 100 };
    const ctx = makeCtx({ pageIndex: 3, first: true });

    // Spec §7.1 example: left = 24 + (3 - 1) % 5 * 30 = 84
    const box = resolveRect(
      anchor,
      {
        left: '{24 + (page.index - 1) % 5 * 30}',
        top: '{first ? 20 : 10}',
        width: '{40}',
        height: 20,
      },
      ctx
    );
    expect(box).toEqual({ x: 84, y: 20, width: 40, height: 20 });

    // Non-numeric / invalid edge expression falls back to omitted (fills axis)
    const fallbackBox = resolveRect(anchor, { left: "{'nope'}", width: '{bad *}' }, ctx);
    expect(fallbackBox).toEqual(anchor);
  });

  it('evaluates evalStringField for dynamic colours, src, set, and gradient', () => {
    const ctx = makeCtx({ dark: true, bookProgress: 0.5, i: 4 });

    expect(evalStringField("{i == floor(book.progress * 9) ? 'gold' : 'muted'}", ctx)).toBe('gold');
    expect(evalStringField('realm/{floor(book.progress * 9)}.png', ctx)).toBe('realm/4.png');
    expect(evalStringField("{dark ? 'moon' : 'sun'}", ctx)).toBe('moon');
    expect(evalStringField("linear-gradient(135deg, {dark ? 'night' : 'sky'}, paper)", ctx)).toBe(
      'linear-gradient(135deg, night, paper)'
    );
    expect(evalStringField('plain-token', ctx)).toBe('plain-token');
    expect(evalStringField(undefined, ctx)).toBeUndefined();
  });
});

// ============================================================================
// 12. GROUP LIMITS & BUDGET HELPERS (§6.6)
// ============================================================================
describe('QA Contract: Group Limits & Render Budgets (§6.6)', () => {
  it('exports exact spec constants', () => {
    expect(MAX_GROUP_DEPTH).toBe(4);
    expect(MAX_GROUP_CHILDREN).toBe(64);
    expect(MAX_GROUP_REPEAT).toBe(32);
    expect(MAX_GROUP_DRAWN).toBe(256);
    expect(MAX_PAGE_DRAWN).toBe(512);
  });

  it('clamps repeat to [0, 32] and defaults non-finite to 1', () => {
    expect(clampGroupRepeat(0)).toBe(0);
    expect(clampGroupRepeat(-5)).toBe(0);
    expect(clampGroupRepeat(1)).toBe(1);
    expect(clampGroupRepeat(3.9)).toBe(3);
    expect(clampGroupRepeat(32)).toBe(32);
    expect(clampGroupRepeat(33)).toBe(32);
    expect(clampGroupRepeat(999)).toBe(32);
    expect(clampGroupRepeat(Number.NaN)).toBe(1);
    expect(clampGroupRepeat(Number.POSITIVE_INFINITY)).toBe(1);
  });

  it('enforces per-group (256) and per-page (512) budgets atomically', () => {
    const pageBudget = createRenderBudget();
    const g1 = { drawn: 0 };

    for (let k = 0; k < MAX_GROUP_DRAWN; k++) {
      expect(consumeLayerBudget(pageBudget, [g1])).toBe(true);
    }
    expect(g1.drawn).toBe(256);
    expect(pageBudget.pageDrawn).toBe(256);

    // 257th in g1 must fail and NOT increment pageBudget
    expect(consumeLayerBudget(pageBudget, [g1])).toBe(false);
    expect(g1.drawn).toBe(256);
    expect(pageBudget.pageDrawn).toBe(256);

    // Second group can consume the remaining 256 up to 512
    const g2 = { drawn: 0 };
    for (let k = 0; k < MAX_GROUP_DRAWN; k++) {
      expect(consumeLayerBudget(pageBudget, [g2])).toBe(true);
    }
    expect(pageBudget.pageDrawn).toBe(512);

    // Page budget exhausted: new group and top-level layer both fail
    const g3 = { drawn: 0 };
    expect(consumeLayerBudget(pageBudget, [g3])).toBe(false);
    expect(consumeLayerBudget(pageBudget)).toBe(false);
    expect(g3.drawn).toBe(0);
    expect(pageBudget.pageDrawn).toBe(512);
  });

  it('does not mutate child or page budget when an ancestor group is exhausted', () => {
    const pageBudget = createRenderBudget();
    const parent = { drawn: MAX_GROUP_DRAWN };
    const child = { drawn: 0 };

    expect(consumeLayerBudget(pageBudget, [parent, child])).toBe(false);
    expect(pageBudget.pageDrawn).toBe(0);
    expect(child.drawn).toBe(0);
  });
});

// ============================================================================
// 13. SKIN AUDIT & WCAG CONTRAST (§5, §9.3, §11)
// ============================================================================
describe('QA Contract: Skin Audit & WCAG Contrast (§5, §9.3, §11)', () => {
  describe('contrastRatio', () => {
    const BLACK = { r: 0, g: 0, b: 0, a: 1 };
    const WHITE = { r: 255, g: 255, b: 255, a: 1 };
    const INK = { r: 42, g: 36, b: 32, a: 1 };
    const PAPER = { r: 244, g: 239, b: 228, a: 1 };

    it('returns 21 for black/white and 1 for identical colors', () => {
      expect(MIN_WCAG_CONTRAST).toBe(4.5);
      expect(contrastRatio(BLACK, WHITE)).toBeCloseTo(21, 5);
      expect(contrastRatio(WHITE, BLACK)).toBeCloseTo(21, 5);
      expect(contrastRatio(BLACK, BLACK)).toBeCloseTo(1, 5);
      expect(contrastRatio(WHITE, WHITE)).toBeCloseTo(1, 5);
      expect(contrastRatio(INK, INK)).toBeCloseTo(1, 5);
    });

    it('is symmetric for opaque color pairs', () => {
      expect(contrastRatio(INK, PAPER)).toBeCloseTo(contrastRatio(PAPER, INK), 10);
      const accent = { r: 160, g: 82, b: 45, a: 1 };
      expect(contrastRatio(accent, PAPER)).toBeCloseTo(contrastRatio(PAPER, accent), 10);
    });

    it('accurately separates WCAG 4.5:1 boundary pairs (#767676 vs #777777 on #ffffff)', () => {
      // #767676 on #ffffff ≈ 4.54:1 (passes AA normal text)
      // #777777 on #ffffff ≈ 4.48:1 (fails AA normal text)
      const passGray = parseHexColor('#767676')!;
      const failGray = parseHexColor('#777777')!;
      expect(contrastRatio(passGray, WHITE)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(passGray, WHITE)).toBeLessThan(4.6);
      expect(contrastRatio(failGray, WHITE)).toBeLessThan(4.5);
      expect(contrastRatio(failGray, WHITE)).toBeGreaterThan(4.4);
    });
  });

  describe('usesLevel2Features', () => {
    it('returns an empty array for a pure Level 1 skin', () => {
      const l1Skin: SkinJson = {
        schema: 1,
        minApp: 1,
        id: 'pure_l1',
        tokens: { background: '#f4efe4', text: '#2a2420' },
        palettes: [{ when: { dark: true }, tokens: { background: '#1c1916', text: '#e6dccb' } }],
        body: { top: 96, bottom: 60, left: 24, right: 24 },
        layers: [
          { type: 'texture', texture: 'paper', anchor: 'page', rect: {}, opacity: 0.3, z: -2 },
          {
            type: 'text',
            value: '{upper(book.name)} — {page.index}/{page.count}',
            anchor: 'top',
            rect: { left: 20, right: 20, top: 20, height: 20 },
            size: 12,
            color: 'text',
          },
          {
            type: 'shape',
            anchor: 'bottom',
            rect: { left: 20, right: 20, top: 10, height: 2 },
            fill: 'text',
            progress: 'chapter.progress',
          },
        ],
      };
      expect(usesLevel2Features(l1Skin)).toEqual([]);
    });

    it('detects group (including nested), when.if (layers & palettes), body.firstTop, §7.1 expressions, time.text, and battery', () => {
      // body.firstTop
      expect(
        usesLevel2Features({
          schema: 1,
          id: 'f_firsttop',
          body: { top: 80, firstTop: 150 },
        })
      ).toContain('body.firstTop');

      // when.if on palette + battery inside when.if
      const palRes = usesLevel2Features({
        schema: 1,
        id: 'f_pal_if',
        palettes: [
          { when: { if: '{battery < 20}' }, tokens: { background: '#111111', text: '#eeeeee' } },
        ],
      });
      expect(palRes).toContain('when.if');
      expect(palRes).toContain('battery');

      // when.if on layer
      expect(
        usesLevel2Features({
          schema: 1,
          id: 'f_layer_if',
          layers: [
            { type: 'text', value: 'Hi', when: { if: '{page.index > 1}' } },
          ],
        })
      ).toContain('when.if');

      // nested group + time.text inside nested child
      const nestedGroupRes = usesLevel2Features({
        schema: 1,
        id: 'f_nested_group',
        layers: [
          {
            type: 'group',
            layers: [
              {
                type: 'group',
                layers: [
                  { type: 'text', value: '{time.text}' },
                ],
              },
            ],
          },
        ],
      });
      expect(nestedGroupRes).toContain('group');
      expect(nestedGroupRes).toContain('time.text');

      // §7.1 numeric rect & numeric fields
      expect(
        usesLevel2Features({
          schema: 1,
          id: 'f_rect_expr',
          layers: [
            { type: 'shape', rect: { left: '{page.index * 10}', top: 10, width: 20, height: 20 } },
          ],
        }).length
      ).toBeGreaterThan(0);

      expect(
        usesLevel2Features({
          schema: 1,
          id: 'f_num_expr',
          layers: [
            { type: 'text', value: 'A', opacity: '{dark ? 0.5 : 1}' },
          ],
        }).length
      ).toBeGreaterThan(0);

      // §7.1 template fill / src / set / gradient
      const dynamicStringLayers: NonNullable<SkinJson['layers']> = [
        { type: 'shape', fill: "{dark ? '#111111' : '#ffffff'}" },
        { type: 'image', src: 'cards/{chapterSeed % 4}.png' },
        { type: 'set', set: "{dark ? 'moon' : 'sun'}", pick: '0' },
        { type: 'shape', gradient: "linear-gradient(180deg, {dark ? '#000000' : '#ffffff'}, #333333)" },
      ];
      for (const layer of dynamicStringLayers) {
        const feats = usesLevel2Features({ schema: 1, id: 'f_str_expr', layers: [layer] });
        expect(feats.length).toBeGreaterThan(0);
      }

      // battery in Level 1 expression field (value)
      expect(
        usesLevel2Features({
          schema: 1,
          id: 'f_battery_val',
          layers: [{ type: 'text', value: '{battery}%' }],
        })
      ).toContain('battery');
    });
  });

  describe('auditSkin', () => {
    const DARK_PALETTE = {
      when: { dark: true },
      tokens: { background: '#1c1916', text: '#e6dccb' },
    };

    it('catches low contrast (< 4.5:1) on base tokens, timeline stops, Oklab midpoints (including midnight wrap), and palettes', () => {
      // Base tokens low contrast (#777777 on #ffffff = ~4.48:1)
      const baseLow = auditSkin({
        schema: 1,
        id: 'base_low',
        tokens: { background: '#ffffff', text: '#777777' },
        palettes: [DARK_PALETTE],
      });
      expect(baseLow.some((w) => w.includes('4.5:1'))).toBe(true);

      // Timeline stop low contrast
      const stopLow = auditSkin({
        schema: 1,
        id: 'stop_low',
        tokens: { background: '#f4efe4', text: '#2a2420' },
        timeline: [
          { at: '06:00', tokens: { background: '#f4efe4', text: '#2a2420' } },
          { at: '12:00', tokens: { background: '#dddddd', text: '#999999' } },
        ],
        palettes: [DARK_PALETTE],
      });
      expect(stopLow.some((w) => w.includes('12:00') && w.includes('4.5:1'))).toBe(true);

      // Oklab midpoint blend > 15 min apart across midnight (23:00 day -> 01:00 night)
      // Midpoint at 00:00 blends dark text on light bg with light text on dark bg -> gray on gray!
      const midnightBlend = auditSkin({
        schema: 1,
        id: 'midnight_blend',
        tokens: { background: '#f4efe4', text: '#2a2420' },
        timeline: [
          { at: '01:00', tokens: { background: '#1c1916', text: '#e6dccb' } },
          { at: '01:15', tokens: { background: '#f4efe4', text: '#2a2420' } },
          { at: '23:00', tokens: { background: '#f4efe4', text: '#2a2420' } },
        ],
        palettes: [DARK_PALETTE],
      });
      expect(midnightBlend.some((w) => w.includes('23:00') && w.includes('01:00') && w.includes('00:00'))).toBe(true);

      // Low contrast dark palette
      const darkPalLow = auditSkin({
        schema: 1,
        id: 'dark_pal_low',
        tokens: { background: '#f4efe4', text: '#2a2420' },
        palettes: [
          { when: { dark: true }, tokens: { background: '#222222', text: '#444444' } },
        ],
      });
      expect(darkPalLow.some((w) => w.includes('4.5:1'))).toBe(true);
    });

    it('does NOT falsely flag day<->night switch when stops are <= 15 min apart (§5)', () => {
      const cleanSwitch = auditSkin({
        schema: 1,
        id: 'clean_switch',
        tokens: { background: '#f4efe4', text: '#2a2420' },
        timeline: [
          { at: '00:00', tokens: { background: '#1c1916', text: '#e6dccb' } },
          { at: '05:15', tokens: { background: '#1c1916', text: '#e6dccb' } },
          { at: '05:30', tokens: { background: '#f4efe4', text: '#2a2420' } },
          { at: '19:45', tokens: { background: '#f1e6d2', text: '#2a2420' } },
          { at: '20:00', tokens: { background: '#1c1916', text: '#e6dccb' } },
        ],
        palettes: [DARK_PALETTE],
      });
      expect(cleanSwitch).toEqual([]);
    });

    it('flags light day background without dark palette, and ignores dark base background without dark palette', () => {
      const lightNoDark = auditSkin({
        schema: 1,
        id: 'light_no_dark',
        tokens: { background: '#f4efe4', text: '#2a2420' },
      });
      expect(lightNoDark.some((w) => w.includes('dark'))).toBe(true);

      const darkNoDark = auditSkin({
        schema: 1,
        id: 'dark_no_dark',
        tokens: { background: '#1c1916', text: '#e6dccb' },
      });
      expect(darkNoDark).toEqual([]);
    });

    it('flags text in top anchor with rect.top < 14, and ignores top >= 14 or other anchors', () => {
      const badTop = auditSkin({
        schema: 1,
        id: 'bad_top',
        tokens: { background: '#1c1916', text: '#e6dccb' },
        layers: [
          { type: 'text', value: 'Too high', anchor: 'top', rect: { left: 20, top: 10, height: 18 } },
        ],
      });
      expect(badTop.some((w) => w.includes('14'))).toBe(true);

      const okTopAndOthers = auditSkin({
        schema: 1,
        id: 'ok_top',
        tokens: { background: '#1c1916', text: '#e6dccb' },
        layers: [
          { type: 'text', value: 'Exact 14', anchor: 'top', rect: { left: 20, top: 14, height: 18 } },
          { type: 'text', value: 'Footer', anchor: 'bottom', rect: { left: 20, top: 4, height: 18 } },
          { type: 'text', value: 'Page', anchor: 'page', rect: { left: 20, top: 0, height: 18 } },
        ],
      });
      expect(okTopAndOthers).toEqual([]);
    });

    it('flags Level 2 features when minApp is 1 or omitted, and does NOT flag when minApp is 2', () => {
      const l2Base: SkinJson = {
        schema: 1,
        id: 'l2_check',
        tokens: { background: '#1c1916', text: '#e6dccb' },
        body: { top: 80, firstTop: 140 },
      };

      const omittedMinApp = auditSkin({ ...l2Base });
      expect(omittedMinApp.some((w) => w.includes('minApp') && w.includes('2'))).toBe(true);

      const explicitMinApp1 = auditSkin({ ...l2Base, minApp: 1 });
      expect(explicitMinApp1.some((w) => w.includes('minApp') && w.includes('2'))).toBe(true);

      const explicitMinApp2 = auditSkin({ ...l2Base, minApp: 2 });
      expect(explicitMinApp2).toEqual([]);
    });

    it('flags missing preview asset only when isZip is true and hasPreviewAsset is false', () => {
      const cleanSkin: SkinJson = {
        schema: 1,
        id: 'prev_check',
        tokens: { background: '#1c1916', text: '#e6dccb' },
      };

      const zipMissing = auditSkin(cleanSkin, { isZip: true, hasPreviewAsset: false });
      expect(zipMissing.some((w) => w.includes('preview.jpg'))).toBe(true);

      expect(auditSkin(cleanSkin, { isZip: true, hasPreviewAsset: true })).toEqual([]);
      expect(auditSkin(cleanSkin, { isZip: false, hasPreviewAsset: false })).toEqual([]);
    });
  });
});
