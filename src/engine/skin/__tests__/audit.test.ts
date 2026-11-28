import { describe, expect, it } from 'vitest';
import { auditSkin, contrastRatio, usesLevel2Features } from '../audit';
import { SkinJson } from '../types';
import { SAMPLE_TEMPLATE_SKIN } from '../../../config/skinPreviewSample';

describe('contrastRatio', () => {
  it('returns 21:1 for pure black vs pure white and 1:1 for identical colours', () => {
    const black = { r: 0, g: 0, b: 0, a: 1 };
    const white = { r: 255, g: 255, b: 255, a: 1 };
    expect(contrastRatio(black, white)).toBeCloseTo(21, 2);
    expect(contrastRatio(white, black)).toBeCloseTo(21, 2);
    expect(contrastRatio(white, white)).toBeCloseTo(1, 2);
  });

  it('composites semi-transparent foreground over opaque background', () => {
    const halfBlack = { r: 0, g: 0, b: 0, a: 0.5 };
    const white = { r: 255, g: 255, b: 255, a: 1 };
    const ratio = contrastRatio(halfBlack, white);
    expect(ratio).toBeGreaterThan(3.5);
    expect(ratio).toBeLessThan(4.5);
  });
});

describe('usesLevel2Features', () => {
  it('returns empty array for pure Level 1 skin', () => {
    expect(usesLevel2Features(SAMPLE_TEMPLATE_SKIN)).toEqual([]);
  });

  it('ignores literal "battery" or "time.text" outside expression braces in text.value', () => {
    const skin: SkinJson = {
      schema: 1,
      minApp: 1,
      id: 'literal_words',
      layers: [
        {
          type: 'text',
          value: 'Low battery warning - check time.text later',
          anchor: 'bottom',
          rect: { left: 10, top: 10, width: 200, height: 20 },
        },
      ],
    };
    expect(usesLevel2Features(skin)).toEqual([]);
  });

  it('detects all Level 2 features', () => {
    const skin: SkinJson = {
      schema: 1,
      minApp: 2,
      id: 'l2_all',
      body: { top: 80, firstTop: 180 },
      palettes: [
        {
          when: { if: '{dark && page.index > 1}' },
          tokens: { background: '#111111', text: '#eeeeee' },
        },
      ],
      layers: [
        {
          type: 'group',
          repeat: 3,
          layers: [
            {
              type: 'text',
              value: '{time.text} {battery}%',
              size: '{first ? 18 : 12}',
              rect: { left: '{i * 20}', top: 16, width: 40, height: 20 },
              color: "{dark ? '#ffffff' : '#000000'}",
            },
          ],
        },
      ],
    };

    const features = usesLevel2Features(skin);
    expect(features).toContain('body.firstTop');
    expect(features).toContain('when.if');
    expect(features).toContain('group');
    expect(features).toContain('time.text');
    expect(features).toContain('battery');
    expect(features).toContain('biểu thức làm giá trị (§7.1)');
  });
});

describe('auditSkin', () => {
  it('produces zero warnings for the official minimal template skin', () => {
    expect(auditSkin(SAMPLE_TEMPLATE_SKIN, { isZip: false })).toEqual([]);
  });

  it('flags low contrast in base tokens and dark palette', () => {
    const skin: SkinJson = {
      schema: 1,
      id: 'low_contrast',
      tokens: { background: '#eeeeee', text: '#bbbbbb' },
      palettes: [
        {
          when: { dark: true },
          tokens: { background: '#222222', text: '#444444' },
        },
      ],
    };
    const warnings = auditSkin(skin);
    expect(warnings.some((w) => w.includes('mặc định') && w.includes('4.5:1'))).toBe(true);
    expect(warnings.some((w) => w.includes('chế độ tối') && w.includes('4.5:1'))).toBe(true);
  });

  it('catches day-to-night Oklab blend contrast drop across > 15 min span', () => {
    const skin: SkinJson = {
      schema: 1,
      id: 'bad_blend',
      tokens: { background: '#ffffff', text: '#111111' },
      timeline: [
        { at: '06:00', tokens: { background: '#ffffff', text: '#111111' } },
        { at: '18:00', tokens: { background: '#ffffff', text: '#111111' } },
        { at: '20:00', tokens: { background: '#111111', text: '#ffffff' } },
        { at: '05:45', tokens: { background: '#111111', text: '#ffffff' } },
      ],
      palettes: [
        { when: { dark: true }, tokens: { background: '#111111', text: '#ffffff' } },
      ],
    };
    const warnings = auditSkin(skin);
    expect(warnings.some((w) => w.includes('18:00–20:00'))).toBe(true);
  });

  it('flags light day background missing a dark palette', () => {
    const skin: SkinJson = {
      schema: 1,
      id: 'no_dark',
      tokens: { background: '#faf6ee', text: '#1f1b18' },
    };
    const warnings = auditSkin(skin);
    expect(warnings.some((w) => w.includes('"dark": true'))).toBe(true);
  });

  it('flags top-anchor text with rect.top < 14', () => {
    const skin: SkinJson = {
      schema: 1,
      id: 'top_clip',
      tokens: { background: '#1a1a1a', text: '#f0f0f0' },
      layers: [
        {
          type: 'text',
          anchor: 'top',
          value: '{chapter.title}',
          rect: { left: 20, top: 6, width: 200, height: 20 },
        },
      ],
    };
    const warnings = auditSkin(skin);
    expect(warnings.some((w) => w.includes('rect.top < 14'))).toBe(true);
  });

  it('flags Level 2 features when minApp < 2', () => {
    const skin: SkinJson = {
      schema: 1,
      minApp: 1,
      id: 'forgot_minapp',
      tokens: { background: '#1a1a1a', text: '#f0f0f0' },
      body: { top: 80, firstTop: 150 },
    };
    const warnings = auditSkin(skin);
    expect(warnings.some((w) => w.includes('Level 2') && w.includes('"minApp": 2'))).toBe(true);

    const fixed = { ...skin, minApp: 2 };
    expect(auditSkin(fixed)).toEqual([]);
  });

  it('flags missing preview asset only when loaded from a zip', () => {
    const skin: SkinJson = {
      schema: 1,
      id: 'no_preview',
      tokens: { background: '#1a1a1a', text: '#f0f0f0' },
    };
    expect(auditSkin(skin, { isZip: true, hasPreviewAsset: false }).some((w) => w.includes('preview.jpg'))).toBe(true);
    expect(auditSkin(skin, { isZip: true, hasPreviewAsset: true })).toEqual([]);
    expect(auditSkin(skin, { isZip: false, hasPreviewAsset: false })).toEqual([]);
  });
});
