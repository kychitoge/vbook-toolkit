import { ExprContext, SkinJson } from './types';
import { matchWhen, parseTimeHHMM } from './when';

export interface RGBA {
  r: number; // 0..255
  g: number; // 0..255
  b: number; // 0..255
  a: number; // 0..1
}

export const DEFAULT_TOKENS: Record<string, string> = {
  background: '#f4efe4',
  text: '#2a2420',
};

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function clamp255(v: number): number {
  return Math.round(v < 0 ? 0 : v > 255 ? 255 : v);
}

/**
 * Parse `#rrggbb` or `#rrggbbaa` (CSS order: alpha last).
 */
export function parseHexColor(hex: string): RGBA | null {
  const s = hex.trim();
  if (!s.startsWith('#')) return null;
  const body = s.slice(1);
  if (body.length === 6 && /^[0-9a-fA-F]{6}$/.test(body)) {
    return {
      r: parseInt(body.slice(0, 2), 16),
      g: parseInt(body.slice(2, 4), 16),
      b: parseInt(body.slice(4, 6), 16),
      a: 1,
    };
  }
  if (body.length === 8 && /^[0-9a-fA-F]{8}$/.test(body)) {
    return {
      r: parseInt(body.slice(0, 2), 16),
      g: parseInt(body.slice(2, 4), 16),
      b: parseInt(body.slice(4, 6), 16),
      a: parseInt(body.slice(6, 8), 16) / 255,
    };
  }
  return null;
}

// --- sRGB <-> Oklab conversion ---

function srgbToLinear(c255: number): number {
  const c = c255 / 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function linearToSrgb(c: number): number {
  const clamped = clamp01(c);
  const v = clamped <= 0.0031308 ? 12.92 * clamped : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055;
  return clamp255(v * 255);
}

function rgbaToOklab(c: RGBA): [number, number, number, number] {
  const r = srgbToLinear(c.r);
  const g = srgbToLinear(c.g);
  const b = srgbToLinear(c.b);

  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);

  const L = 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s;

  return [L, A, B, c.a];
}

function oklabToRgba(L: number, A: number, B: number, alpha: number): RGBA {
  const l_ = L + 0.3963377774 * A + 0.2158037573 * B;
  const m_ = L - 0.1055613458 * A - 0.0638541728 * B;
  const s_ = L - 0.0894841775 * A - 1.2914855480 * B;

  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;

  const r = +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  const g = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  const b = -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s;

  return {
    r: linearToSrgb(r),
    g: linearToSrgb(g),
    b: linearToSrgb(b),
    a: clamp01(alpha),
  };
}

export function blendOklab(c1: RGBA, c2: RGBA, t: number): RGBA {
  const k = clamp01(t);
  if (k <= 0) return c1;
  if (k >= 1) return c2;
  const [L1, a1, b1, al1] = rgbaToOklab(c1);
  const [L2, a2, b2, al2] = rgbaToOklab(c2);
  return oklabToRgba(
    L1 + (L2 - L1) * k,
    a1 + (a2 - a1) * k,
    b1 + (b2 - b1) * k,
    al1 + (al2 - al1) * k
  );
}

/**
 * Resolve a color string (`#rrggbb`, `#rrggbbaa`, token name, or `...@55%`)
 * against a token map, following token references up to 4 levels (§5).
 */
export function resolveColor(
  value: string | undefined,
  tokens: Record<string, string>,
  depth = 0,
  eink = false
): RGBA | null {
  if (!value || depth > 5) return null;
  let raw = value.trim();
  if (!raw) return null;

  let opacityMult = 1;
  const atIdx = raw.lastIndexOf('@');
  if (atIdx !== -1) {
    const pctStr = raw.slice(atIdx + 1).trim();
    if (pctStr.endsWith('%')) {
      const pct = Number(pctStr.slice(0, -1));
      if (Number.isFinite(pct)) {
        opacityMult = clamp01(pct / 100);
        raw = raw.slice(0, atIdx).trim();
      }
    }
  }

  let parsed: RGBA | null = null;
  if (raw.startsWith('#')) {
    parsed = parseHexColor(raw);
  } else if (Object.prototype.hasOwnProperty.call(tokens, raw)) {
    // Token reference — up to 4 levels of token-to-token indirection
    if (depth >= 5) return null;
    parsed = resolveColor(tokens[raw], tokens, depth + 1, false);
  }

  if (!parsed) return null;

  const result: RGBA = {
    r: parsed.r,
    g: parsed.g,
    b: parsed.b,
    a: clamp01(parsed.a * opacityMult),
  };

  if (eink) {
    const lum = relativeLuminance(result);
    return lum > 0.45
      ? { r: 255, g: 255, b: 255, a: result.a }
      : { r: 0, g: 0, b: 0, a: result.a };
  }

  return result;
}

export function relativeLuminance(c: RGBA): number {
  const r = srgbToLinear(c.r);
  const g = srgbToLinear(c.g);
  const b = srgbToLinear(c.b);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function rgbaToCss(c: RGBA | null, fallback = 'transparent'): string {
  if (!c) return fallback;
  if (c.a >= 0.999) {
    return `rgb(${c.r}, ${c.g}, ${c.b})`;
  }
  return `rgba(${c.r}, ${c.g}, ${c.b}, ${Number(c.a.toFixed(4))})`;
}

export function rgbaToHex(c: RGBA): string {
  const h = (n: number) => clamp255(n).toString(16).padStart(2, '0');
  return `#${h(c.r)}${h(c.g)}${h(c.b)}`;
}

/**
 * Quantize minute to 15-minute steps (§5: "the clock moves in 15-minute steps").
 */
export function quantizeMinute15(minute: number): number {
  const m = ((minute % 1440) + 1440) % 1440;
  return Math.floor(m / 15) * 15;
}

/**
 * Resolve all tokens for the current time & dark mode (§5):
 * `tokens` -> `timeline` (Oklab blend, wrap midnight) -> matching `palettes` in order.
 */
export function resolveTokens(
  skin: SkinJson,
  opts: { minute: number | null; dark: boolean; first?: boolean; exprCtx?: ExprContext }
): Record<string, string> {
  const base: Record<string, string> = {
    ...DEFAULT_TOKENS,
    ...(skin.tokens ?? {}),
  };

  // 1. Timeline interpolation
  const timeline = skin.timeline ?? [];
  if (timeline.length > 0 && opts.minute !== null) {
    const parsedStops = timeline
      .map((s) => ({ minute: parseTimeHHMM(s.at), tokens: s.tokens ?? {} }))
      .filter((s): s is { minute: number; tokens: Record<string, string> } => s.minute !== null)
      .sort((a, b) => a.minute - b.minute);

    if (parsedStops.length === 1) {
      Object.assign(base, parsedStops[0].tokens);
    } else if (parsedStops.length > 1) {
      const m = quantizeMinute15(opts.minute);
      // Find surrounding stops wrapping around midnight
      let prevIdx = parsedStops.length - 1;
      let nextIdx = 0;
      for (let i = 0; i < parsedStops.length; i++) {
        if (parsedStops[i].minute <= m) {
          prevIdx = i;
          nextIdx = (i + 1) % parsedStops.length;
        }
      }

      const prev = parsedStops[prevIdx];
      const next = parsedStops[nextIdx];
      const span =
        next.minute > prev.minute
          ? next.minute - prev.minute
          : 1440 - prev.minute + next.minute;
      const elapsed = m >= prev.minute ? m - prev.minute : 1440 - prev.minute + m;
      const t = span > 0 ? clamp01(elapsed / span) : 0;

      // Resolve prev & next token maps against base so token references work
      const prevMap = { ...base, ...prev.tokens };
      const nextMap = { ...base, ...next.tokens };
      const keys = new Set([...Object.keys(prev.tokens), ...Object.keys(next.tokens)]);

      for (const key of keys) {
        const c1 = resolveColor(prevMap[key], prevMap);
        const c2 = resolveColor(nextMap[key], nextMap);
        if (c1 && c2) {
          const blended = blendOklab(c1, c2, t);
          if (blended.a >= 0.999) {
            base[key] = rgbaToHex(blended);
          } else {
            const aHex = clamp255(blended.a * 255).toString(16).padStart(2, '0');
            base[key] = `${rgbaToHex(blended)}${aHex}`;
          }
        } else if (t < 0.5 && prev.tokens[key] !== undefined) {
          base[key] = prev.tokens[key];
        } else if (next.tokens[key] !== undefined) {
          base[key] = next.tokens[key];
        }
      }
    }
  }

  // 2. Palettes in order
  const palettes = skin.palettes ?? [];
  for (const p of palettes) {
    if (
      matchWhen(p.when, {
        first: opts.first ?? false,
        dark: opts.dark,
        minute: opts.minute,
        exprCtx: opts.exprCtx,
      })
    ) {
      Object.assign(base, p.tokens ?? {});
    }
  }

  return base;
}
