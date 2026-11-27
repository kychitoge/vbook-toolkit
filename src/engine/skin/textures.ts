import { TextureName } from './types';
import { relativeLuminance, RGBA } from './color';

export const TILE_SIZE = 180;

export const TEXTURE_SEEDS: Record<TextureName, number> = {
  paper: 7,
  do: 8,
  linen: 9,
  aged: 10,
};

/**
 * Deterministic Mulberry32 PRNG matching vBook's procedural texture generator.
 */
export function createRng(seed: number) {
  let s = seed >>> 0;
  const next = () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    range: (min: number, max: number) => min + next() * (max - min),
  };
}

export function forEachTilePos(
  x: number,
  y: number,
  margin: number,
  fn: (nx: number, ny: number) => void
) {
  for (const dx of [-TILE_SIZE, 0, TILE_SIZE]) {
    for (const dy of [-TILE_SIZE, 0, TILE_SIZE]) {
      const nx = x + dx;
      const ny = y + dy;
      if (
        nx + margin >= 0 &&
        nx - margin <= TILE_SIZE &&
        ny + margin >= 0 &&
        ny - margin <= TILE_SIZE
      ) {
        fn(nx, ny);
      }
    }
  }
}

export type TileOp =
  | { kind: 'blotch'; x: number; y: number; r: number; a: number }
  | { kind: 'speckle'; x: number; y: number; size: number; a: number }
  | {
      kind: 'fiber';
      x: number;
      y: number;
      dx: number;
      dy: number;
      cxOff: number;
      cyOff: number;
      len: number;
      w: number;
      a: number;
    }
  | { kind: 'rect'; x: number; y: number; w: number; h: number; a: number };

/**
 * Pure operation builder: preserves exact RNG call order from vBook app.
 */
export function buildTileOps(name: TextureName): TileOp[] {
  const rng = createRng(TEXTURE_SEEDS[name]);
  const ops: TileOp[] = [];

  const pushBlotches = (
    count: number,
    minR: number,
    maxR: number,
    minA: number,
    maxA: number
  ) => {
    for (let i = 0; i < count; i++) {
      const x = rng.next() * TILE_SIZE;
      const y = rng.next() * TILE_SIZE;
      const r = rng.range(minR, maxR);
      const a = rng.range(minA, maxA);
      ops.push({ kind: 'blotch', x, y, r, a });
    }
  };

  const pushSpeckles = (count: number, minA: number, maxA: number) => {
    for (let i = 0; i < count; i++) {
      const a = rng.range(minA, maxA);
      const x = rng.next() * TILE_SIZE;
      const y = rng.next() * TILE_SIZE;
      const size = rng.range(0.6, 0.7);
      ops.push({ kind: 'speckle', x, y, size, a });
    }
  };

  if (name === 'paper') {
    pushBlotches(26, 10, 42, 0.03, 0.06);
    pushSpeckles(5000, 0.05, 0.13);
  } else if (name === 'do') {
    pushBlotches(22, 12, 46, 0.03, 0.07);
    pushSpeckles(3500, 0.05, 0.12);
    for (let i = 0; i < 170; i++) {
      const a = rng.range(0.1, 0.22);
      const w = rng.range(0.5, 1.1);
      const x = rng.next() * TILE_SIZE;
      const y = rng.next() * TILE_SIZE;
      const len = rng.range(6, 20);
      const angle = rng.next() * Math.PI * 2;
      const dx = Math.cos(angle) * len;
      const dy = Math.sin(angle) * len;
      const cxOff = rng.range(-4, 8);
      const cyOff = rng.range(-4, 8);
      ops.push({ kind: 'fiber', x, y, dx, dy, cxOff, cyOff, len, w, a });
    }
  } else if (name === 'linen') {
    pushBlotches(12, 16, 50, 0.02, 0.04);
    for (let pos = 0; pos < TILE_SIZE; pos += 2.5) {
      ops.push({ kind: 'rect', x: pos, y: 0, w: 0.9, h: TILE_SIZE, a: rng.range(0.03, 0.09) });
      ops.push({ kind: 'rect', x: 0, y: pos, w: TILE_SIZE, h: 0.9, a: rng.range(0.03, 0.09) });
    }
    pushSpeckles(900, 0.03, 0.07);
  } else if (name === 'aged') {
    pushBlotches(30, 14, 56, 0.05, 0.1);
    pushSpeckles(4000, 0.05, 0.13);
    pushBlotches(14, 2, 6, 0.1, 0.18);
  }

  return ops;
}

export function isLightPaper(paperRgba: RGBA): boolean {
  return relativeLuminance(paperRgba) > 0.4;
}

const tileUrlCache = new Map<string, string>();

/**
 * Render and cache a 180x180 dp texture tile as an object URL (or data URL fallback).
 */
export function getTextureTileUrl(
  name: TextureName,
  isLight: boolean,
  dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 3) : 1
): string {
  const safeDpr = Math.max(1, Math.min(dpr, 3));
  const key = `${name}|${isLight ? 1 : 0}|${safeDpr}`;
  const cached = tileUrlCache.get(key);
  if (cached) return cached;

  if (typeof document === 'undefined') return '';

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(TILE_SIZE * safeDpr));
  canvas.height = Math.max(1, Math.round(TILE_SIZE * safeDpr));
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.scale(safeDpr, safeDpr);
  const rgb = isLight ? '58, 42, 20' : '255, 255, 255';
  const ops = buildTileOps(name);

  for (const op of ops) {
    if (op.kind === 'blotch') {
      forEachTilePos(op.x, op.y, op.r, (nx, ny) => {
        const grad = ctx.createRadialGradient(nx, ny, 0, nx, ny, op.r);
        grad.addColorStop(0, `rgba(${rgb}, ${op.a})`);
        grad.addColorStop(1, `rgba(${rgb}, 0)`);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(nx, ny, op.r, 0, Math.PI * 2);
        ctx.fill();
      });
    } else if (op.kind === 'speckle') {
      ctx.fillStyle = `rgba(${rgb}, ${op.a})`;
      forEachTilePos(op.x, op.y, op.size, (nx, ny) => {
        ctx.fillRect(nx - op.size * 0.5, ny - op.size * 0.5, op.size, op.size);
      });
    } else if (op.kind === 'fiber') {
      ctx.lineCap = 'round';
      ctx.strokeStyle = `rgba(${rgb}, ${op.a})`;
      ctx.lineWidth = op.w;
      forEachTilePos(op.x, op.y, op.len, (nx, ny) => {
        ctx.beginPath();
        ctx.moveTo(nx, ny);
        ctx.quadraticCurveTo(
          nx + op.dx * 0.5 + op.cxOff,
          ny + op.dy * 0.5 + op.cyOff,
          nx + op.dx,
          ny + op.dy
        );
        ctx.stroke();
      });
    } else if (op.kind === 'rect') {
      ctx.fillStyle = `rgba(${rgb}, ${op.a})`;
      ctx.fillRect(op.x, op.y, op.w, op.h);
    }
  }

  const url = canvas.toDataURL('image/png');
  tileUrlCache.set(key, url);
  return url;
}
