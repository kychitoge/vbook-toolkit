import { describe, it, expect } from 'vitest';
import { resolveGradient } from '../gradient';

const TOKENS: Record<string, string> = {
  sky: '#87ceeb',
  fog: '#ffffff',
  paper: '#f4efe4',
  glow: '#ffd700',
};

describe('CSS gradient parser & resolver (§6.2)', () => {
  it('resolves linear-gradient with angle, tokens, @NN%, and hex', () => {
    const css = resolveGradient(
      'linear-gradient(135deg, sky, fog@60% 45%, paper)',
      TOKENS,
      false
    );
    expect(css).toBe(
      'linear-gradient(135deg, rgb(135, 206, 235), rgba(255, 255, 255, 0.6) 45%, rgb(244, 239, 228))'
    );
  });

  it('resolves linear-gradient with direction keywords and without direction', () => {
    expect(resolveGradient('linear-gradient(sky, paper)', TOKENS)).toBe(
      'linear-gradient(rgb(135, 206, 235), rgb(244, 239, 228))'
    );
    expect(resolveGradient('linear-gradient(to bottom left, #112233, #445566)', TOKENS)).toBe(
      'linear-gradient(to bottom left, rgb(17, 34, 51), rgb(68, 85, 102))'
    );
    expect(resolveGradient('linear-gradient(0.25turn, sky, paper)', TOKENS)).toBe(
      'linear-gradient(0.25turn, rgb(135, 206, 235), rgb(244, 239, 228))'
    );
  });

  it('resolves radial-gradient with shape, extent, position, and transparent', () => {
    expect(
      resolveGradient('radial-gradient(circle at 80% 8%, glow, transparent 35%)', TOKENS)
    ).toBe('radial-gradient(circle at 80% 8%, rgb(255, 215, 0), transparent 35%)');
    expect(
      resolveGradient('radial-gradient(ellipse closest-side at top right, sky, transparent)', TOKENS)
    ).toBe('radial-gradient(ellipse closest-side at top right, rgb(135, 206, 235), transparent)');
  });

  it('returns null on E-ink mode', () => {
    expect(resolveGradient('linear-gradient(sky, paper)', TOKENS, true)).toBeNull();
  });

  it('rejects unsupported gradient types, px units, stop count limits, and CSS injection', () => {
    expect(resolveGradient('repeating-linear-gradient(sky, paper)', TOKENS)).toBeNull();
    expect(resolveGradient('conic-gradient(sky, paper)', TOKENS)).toBeNull();
    expect(resolveGradient('linear-gradient(sky 10px, paper 20px)', TOKENS)).toBeNull();
    expect(resolveGradient('radial-gradient(circle 100px, sky, paper)', TOKENS)).toBeNull();
    expect(resolveGradient('radial-gradient(circle at 10px 20px, sky, paper)', TOKENS)).toBeNull();
    expect(resolveGradient('radial-gradient(circle at top 20%, sky, paper)', TOKENS)).toBeNull();
    expect(resolveGradient('radial-gradient(circle at 20% left, sky, paper)', TOKENS)).toBeNull();
    expect(resolveGradient('linear-gradient(to left right, sky, paper)', TOKENS)).toBeNull();
    expect(resolveGradient('linear-gradient(sky)', TOKENS)).toBeNull();

    // > 16 stops rejected
    const seventeenStops = Array.from({ length: 17 }, () => 'sky').join(', ');
    expect(resolveGradient(`linear-gradient(${seventeenStops})`, TOKENS)).toBeNull();
    const sixteenStops = Array.from({ length: 16 }, () => 'sky').join(', ');
    expect(resolveGradient(`linear-gradient(${sixteenStops})`, TOKENS)).not.toBeNull();

    // CSS injection attempts
    expect(
      resolveGradient('linear-gradient(sky, paper); background: url(https://evil.com)', TOKENS)
    ).toBeNull();
    expect(resolveGradient('linear-gradient(unknownToken, paper)', TOKENS)).toBeNull();
  });
});
