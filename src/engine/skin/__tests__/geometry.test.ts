import { describe, it, expect } from 'vitest';
import { getAnchorBoxes, resolveRect } from '../geometry';

describe('skin geometry (§4)', () => {
  it('computes 4 anchor boxes with default body insets', () => {
    const boxes = getAnchorBoxes(400, 800);
    expect(boxes.page).toEqual({ x: 0, y: 0, width: 400, height: 800 });
    expect(boxes.top).toEqual({ x: 0, y: 0, width: 400, height: 48 });
    expect(boxes.body).toEqual({ x: 24, y: 48, width: 352, height: 712 });
    expect(boxes.bottom).toEqual({ x: 0, y: 760, width: 400, height: 40 });
  });

  it('resolves all 5 axis rules and negative margins', () => {
    const anchor = { x: 20, y: 100, width: 300, height: 500 };

    // 1. left + right (width ignored)
    expect(resolveRect(anchor, { left: 10, right: 30, width: 999 })).toEqual({
      x: 30,
      y: 100,
      width: 260,
      height: 500,
    });

    // 2. left + width / left only
    expect(resolveRect(anchor, { left: 10, width: 50 })).toEqual({
      x: 30,
      y: 100,
      width: 50,
      height: 500,
    });
    expect(resolveRect(anchor, { left: 10 })).toEqual({
      x: 30,
      y: 100,
      width: 290,
      height: 500,
    });

    // 3. right + width / right only
    expect(resolveRect(anchor, { right: 10, width: 50 })).toEqual({
      x: 260,
      y: 100,
      width: 50,
      height: 500,
    });
    expect(resolveRect(anchor, { right: 10 })).toEqual({
      x: 20,
      y: 100,
      width: 290,
      height: 500,
    });

    // 4. width only -> centred
    expect(resolveRect(anchor, { width: 100, height: 200 })).toEqual({
      x: 120,
      y: 250,
      width: 100,
      height: 200,
    });

    // 5. negative idiom (paper card behind body)
    expect(
      resolveRect(anchor, { left: -14, right: -14, top: -12, bottom: -12 })
    ).toEqual({
      x: 6,
      y: 88,
      width: 328,
      height: 524,
    });
  });
});
