import { describe, it, expect } from 'vitest';
import {
  createRng,
  buildTileOps,
  forEachTilePos,
  isLightPaper,
  TEXTURE_SEEDS,
} from '../textures';

describe('skin procedural textures', () => {
  it('produces deterministic Mulberry32 sequence for seed 7', () => {
    const rng = createRng(TEXTURE_SEEDS.paper);
    const seq = [rng.next(), rng.next(), rng.next()];
    const rng2 = createRng(7);
    expect([rng2.next(), rng2.next(), rng2.next()]).toEqual(seq);
    expect(seq[0]).toBeGreaterThanOrEqual(0);
    expect(seq[0]).toBeLessThan(1);
  });

  it('builds exact operation counts and order for paper, do, linen, aged', () => {
    const paperOps = buildTileOps('paper');
    expect(paperOps).toHaveLength(26 + 5000);
    expect(paperOps[0].kind).toBe('blotch');
    expect(paperOps[26].kind).toBe('speckle');

    const doOps = buildTileOps('do');
    expect(doOps).toHaveLength(22 + 3500 + 170);
    expect(doOps[doOps.length - 1].kind).toBe('fiber');

    const linenOps = buildTileOps('linen');
    // 12 blotches + 72*2 rects + 900 speckles
    expect(linenOps).toHaveLength(12 + 72 * 2 + 900);
    expect(linenOps[12].kind).toBe('rect');

    const agedOps = buildTileOps('aged');
    expect(agedOps).toHaveLength(30 + 4000 + 14);
    expect(agedOps[agedOps.length - 1].kind).toBe('blotch');
  });

  it('wraps edge elements across 3x3 grid and chooses ink by luminance threshold 0.4', () => {
    const pts: Array<[number, number]> = [];
    forEachTilePos(2, 2, 10, (nx, ny) => pts.push([nx, ny]));
    // Near top-left corner -> should wrap to +180 on x, y, and both
    expect(pts.length).toBe(4);

    expect(isLightPaper({ r: 0xf4, g: 0xef, b: 0xe4, a: 1 })).toBe(true);
    expect(isLightPaper({ r: 0x1c, g: 0x19, b: 0x16, a: 1 })).toBe(false);
  });
});
