import { AnchorType, BodyInsets, RectSpec } from './types';

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const DEFAULT_BODY: Required<BodyInsets> = {
  top: 48,
  bottom: 40,
  left: 24,
  right: 24,
};

export function normalizeBody(body?: BodyInsets): Required<BodyInsets> {
  return {
    top: typeof body?.top === 'number' && Number.isFinite(body.top) ? body.top : DEFAULT_BODY.top,
    bottom: typeof body?.bottom === 'number' && Number.isFinite(body.bottom) ? body.bottom : DEFAULT_BODY.bottom,
    left: typeof body?.left === 'number' && Number.isFinite(body.left) ? body.left : DEFAULT_BODY.left,
    right: typeof body?.right === 'number' && Number.isFinite(body.right) ? body.right : DEFAULT_BODY.right,
  };
}

/**
 * Compute the four anchor boxes for a page of dimensions (pageW, pageH) in dp.
 */
export function getAnchorBoxes(
  pageW: number,
  pageH: number,
  bodyInsets?: BodyInsets
): Record<AnchorType, Box> {
  const b = normalizeBody(bodyInsets);
  const bodyW = Math.max(0, pageW - b.left - b.right);
  const bodyH = Math.max(0, pageH - b.top - b.bottom);

  return {
    page: { x: 0, y: 0, width: pageW, height: pageH },
    top: { x: 0, y: 0, width: pageW, height: Math.max(0, b.top) },
    body: { x: b.left, y: b.top, width: bodyW, height: bodyH },
    bottom: { x: 0, y: Math.max(0, pageH - b.bottom), width: pageW, height: Math.max(0, b.bottom) },
  };
}

function resolveAxis(
  start: number | undefined,
  end: number | undefined,
  size: number | undefined,
  anchorSize: number
): { offset: number; length: number } {
  const hasStart = typeof start === 'number' && Number.isFinite(start);
  const hasEnd = typeof end === 'number' && Number.isFinite(end);
  const hasSize = typeof size === 'number' && Number.isFinite(size);

  if (hasStart && hasEnd) {
    // Pinned both sides; size ignored
    return { offset: start!, length: Math.max(0, anchorSize - start! - end!) };
  }
  if (hasStart) {
    // From start; no size -> stretches to opposite edge
    const length = hasSize ? Math.max(0, size!) : Math.max(0, anchorSize - start!);
    return { offset: start!, length };
  }
  if (hasEnd) {
    // From end; no size -> stretches to start edge
    const length = hasSize ? Math.max(0, size!) : Math.max(0, anchorSize - end!);
    return { offset: anchorSize - end! - length, length };
  }
  if (hasSize) {
    // Size only -> centred
    const length = Math.max(0, size!);
    return { offset: (anchorSize - length) / 2, length };
  }
  // Nothing -> fills the axis
  return { offset: 0, length: Math.max(0, anchorSize) };
}

/**
 * Resolve a layer's `rect` inside its `anchor` box (§4).
 */
export function resolveRect(anchor: Box, rect?: RectSpec): Box {
  const r = rect ?? {};
  const horiz = resolveAxis(r.left, r.right, r.width, anchor.width);
  const vert = resolveAxis(r.top, r.bottom, r.height, anchor.height);

  return {
    x: anchor.x + horiz.offset,
    y: anchor.y + vert.offset,
    width: horiz.length,
    height: vert.length,
  };
}
