import { resolveColor, rgbaToCss } from './color';

export const MAX_GRADIENT_STOPS = 16;

const ANGLE_REGEX = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(deg|turn|rad|grad)$/i;
const PERCENT_REGEX = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)%$/;
const LINEAR_SIDES = new Set(['top', 'bottom', 'left', 'right']);
const RADIAL_SHAPES = new Set(['circle', 'ellipse']);
const RADIAL_EXTENTS = new Set([
  'farthest-corner',
  'closest-side',
  'farthest-side',
  'closest-corner',
]);
const POS_KEYWORDS = new Set(['left', 'center', 'right', 'top', 'bottom']);
const HORIZ_KEYWORDS = new Set(['left', 'right']);
const VERT_KEYWORDS = new Set(['top', 'bottom']);

function parseLinearDirection(part: string): string | null {
  const trimmed = part.trim();
  if (ANGLE_REGEX.test(trimmed)) {
    return trimmed.toLowerCase();
  }
  const tokens = trimmed.toLowerCase().split(/\s+/);
  if (tokens[0] !== 'to' || tokens.length < 2 || tokens.length > 3) {
    return null;
  }
  const s1 = tokens[1];
  if (!LINEAR_SIDES.has(s1)) return null;
  if (tokens.length === 2) {
    return `to ${s1}`;
  }
  const s2 = tokens[2];
  if (!LINEAR_SIDES.has(s2) || s1 === s2) return null;
  const s1Horiz = HORIZ_KEYWORDS.has(s1);
  const s2Horiz = HORIZ_KEYWORDS.has(s2);
  if (s1Horiz === s2Horiz) return null; // conflicting axis (e.g. left right, top bottom)
  return `to ${s1} ${s2}`;
}

function isPosToken(tok: string): boolean {
  return PERCENT_REGEX.test(tok) || POS_KEYWORDS.has(tok);
}

function parseRadialPrelude(part: string): string | null {
  const tokens = part.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return null;

  let shape: string | null = null;
  let extent: string | null = null;
  let posTokens: string[] | null = null;

  let idx = 0;
  while (idx < tokens.length) {
    const tok = tokens[idx];
    if (tok === 'at') {
      const rest = tokens.slice(idx + 1);
      if (rest.length < 1 || rest.length > 2) return null;
      if (!rest.every(isPosToken)) return null;
      if (rest.length === 2) {
        const [p1, p2] = rest;
        if (HORIZ_KEYWORDS.has(p1) && HORIZ_KEYWORDS.has(p2)) return null;
        if (VERT_KEYWORDS.has(p1) && VERT_KEYWORDS.has(p2)) return null;
        // In 2-value CSS <position>, percentage cannot pair with a mismatched axis keyword
        if (VERT_KEYWORDS.has(p1) && PERCENT_REGEX.test(p2)) return null;
        if (PERCENT_REGEX.test(p1) && HORIZ_KEYWORDS.has(p2)) return null;
      }
      posTokens = rest;
      idx = tokens.length;
      break;
    }
    if (RADIAL_SHAPES.has(tok)) {
      if (shape !== null) return null;
      shape = tok;
      idx++;
      continue;
    }
    if (RADIAL_EXTENTS.has(tok)) {
      if (extent !== null) return null;
      extent = tok;
      idx++;
      continue;
    }
    // Any other token (e.g. px radius, unknown keyword) is invalid
    return null;
  }

  if (shape === null && extent === null && posTokens === null) {
    return null;
  }

  const out: string[] = [];
  if (shape) out.push(shape);
  if (extent) out.push(extent);
  if (posTokens) out.push('at', ...posTokens);
  return out.join(' ');
}

function resolveStop(part: string, tokens: Record<string, string>): string | null {
  const pieces = part.trim().split(/\s+/).filter(Boolean);
  if (pieces.length < 1 || pieces.length > 2) return null;

  const colorToken = pieces[0];
  let resolvedColor: string;
  if (colorToken.toLowerCase() === 'transparent') {
    resolvedColor = 'transparent';
  } else {
    const rgba = resolveColor(colorToken, tokens, 0, false);
    if (!rgba) return null;
    resolvedColor = rgbaToCss(rgba);
  }

  if (pieces.length === 1) {
    return resolvedColor;
  }

  const posToken = pieces[1];
  if (!PERCENT_REGEX.test(posToken)) {
    return null;
  }
  return `${resolvedColor} ${posToken}`;
}

function looksLikeLinearDirection(part: string): boolean {
  const lower = part.trim().toLowerCase();
  if (lower.startsWith('to ')) return true;
  if (/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)[a-z%]+$/i.test(lower)) return true;
  return false;
}

function looksLikeRadialPrelude(part: string): boolean {
  const tokens = part.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return false;
  if (tokens.includes('at')) return true;
  return tokens.some((t) => RADIAL_SHAPES.has(t) || RADIAL_EXTENTS.has(t));
}

/**
 * Safely parse and rewrite a vBook §6.2 CSS gradient (`linear-gradient` or `radial-gradient`)
 * using resolved skin colour tokens.
 *
 * Returns `null` on E-ink, unsupported gradient types (`repeating-*`, `conic-gradient`),
 * `px` lengths, < 2 or > 16 stops, invalid tokens, or any unsafe CSS characters.
 */
export function resolveGradient(
  raw: string | undefined,
  tokens: Record<string, string>,
  eink = false
): string | null {
  if (eink || typeof raw !== 'string') return null;

  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 1024) return null;
  if (/[;{}\r\n\\]/.test(trimmed)) return null;

  const match = /^(linear-gradient|radial-gradient)\(([^()]+)\)$/i.exec(trimmed);
  if (!match) return null;

  const fnName = match[1].toLowerCase() as 'linear-gradient' | 'radial-gradient';
  const inner = match[2];
  const parts = inner.split(',').map((p) => p.trim());
  if (parts.some((p) => p.length === 0)) return null;

  let prelude: string | null = null;
  let stopStartIdx = 0;

  if (fnName === 'linear-gradient') {
    const dir = parseLinearDirection(parts[0]);
    if (dir !== null) {
      prelude = dir;
      stopStartIdx = 1;
    } else if (looksLikeLinearDirection(parts[0])) {
      return null;
    }
  } else {
    const rad = parseRadialPrelude(parts[0]);
    if (rad !== null && parts.length >= 3) {
      prelude = rad;
      stopStartIdx = 1;
    } else if (looksLikeRadialPrelude(parts[0])) {
      // Looks like a radial prelude but failed validation or has < 2 stops after it
      return null;
    }
  }

  const stopParts = parts.slice(stopStartIdx);
  if (stopParts.length < 2 || stopParts.length > MAX_GRADIENT_STOPS) {
    return null;
  }

  const resolvedStops: string[] = [];
  for (const sp of stopParts) {
    const stop = resolveStop(sp, tokens);
    if (!stop) return null;
    resolvedStops.push(stop);
  }

  const args = prelude ? `${prelude}, ${resolvedStops.join(', ')}` : resolvedStops.join(', ');
  return `${fnName}(${args})`;
}
