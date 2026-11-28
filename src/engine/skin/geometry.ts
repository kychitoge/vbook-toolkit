import { AnchorType, BodyInsets, ExprContext, ExprNum, RectSpec } from './types';
import { evalOptionalNumericField } from './expression';

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface NormalizedBody {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export const DEFAULT_BODY: NormalizedBody = {
  top: 48,
  bottom: 40,
  left: 24,
  right: 24,
};

export function normalizeBody(body?: BodyInsets): NormalizedBody {
  return {
    top: typeof body?.top === 'number' && Number.isFinite(body.top) ? body.top : DEFAULT_BODY.top,
    bottom: typeof body?.bottom === 'number' && Number.isFinite(body.bottom) ? body.bottom : DEFAULT_BODY.bottom,
    left: typeof body?.left === 'number' && Number.isFinite(body.left) ? body.left : DEFAULT_BODY.left,
    right: typeof body?.right === 'number' && Number.isFinite(body.right) ? body.right : DEFAULT_BODY.right,
  };
}

/**
 * Compute effective top inset for a page, honoring `body.firstTop` on the chapter's
 * opening page (§3: clamped so the opening page keeps at least half the normal text height).
 */
export function resolveEffectiveBodyTop(
  pageH: number,
  body: NormalizedBody,
  firstTop: number | undefined,
  isFirstPage: boolean
): number {
  if (!isFirstPage || typeof firstTop !== 'number' || !Number.isFinite(firstTop)) {
    return body.top;
  }
  const normalBodyH = Math.max(0, pageH - body.top - body.bottom);
  const maxTop = body.top + normalBodyH / 2;
  return Math.max(0, Math.min(firstTop, maxTop));
}

/**
 * Compute the four anchor boxes for a page of dimensions (pageW, pageH) in dp.
 */
export function getAnchorBoxes(
  pageW: number,
  pageH: number,
  bodyInsets?: BodyInsets,
  isFirstPage = false
): Record<AnchorType, Box> {
  const b = normalizeBody(bodyInsets);
  const effectiveTop = resolveEffectiveBodyTop(pageH, b, bodyInsets?.firstTop, isFirstPage);
  const bodyW = Math.max(0, pageW - b.left - b.right);
  const bodyH = Math.max(0, pageH - effectiveTop - b.bottom);

  return {
    page: { x: 0, y: 0, width: pageW, height: pageH },
    top: { x: 0, y: 0, width: pageW, height: Math.max(0, effectiveTop) },
    body: { x: b.left, y: effectiveTop, width: bodyW, height: bodyH },
    bottom: { x: 0, y: Math.max(0, pageH - b.bottom), width: pageW, height: Math.max(0, b.bottom) },
  };
}

function resolveRectEdge(edge: ExprNum | undefined, ctx?: ExprContext): number | undefined {
  if (ctx) {
    return evalOptionalNumericField(edge, ctx);
  }
  return typeof edge === 'number' && Number.isFinite(edge) ? edge : undefined;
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
 * Resolve a layer's `rect` inside its `anchor` box (§4, §7.1).
 */
export function resolveRect(anchor: Box, rect?: RectSpec, ctx?: ExprContext): Box {
  const r = rect ?? {};
  const horiz = resolveAxis(
    resolveRectEdge(r.left, ctx),
    resolveRectEdge(r.right, ctx),
    resolveRectEdge(r.width, ctx),
    anchor.width
  );
  const vert = resolveAxis(
    resolveRectEdge(r.top, ctx),
    resolveRectEdge(r.bottom, ctx),
    resolveRectEdge(r.height, ctx),
    anchor.height
  );

  return {
    x: anchor.x + horiz.offset,
    y: anchor.y + vert.offset,
    width: horiz.length,
    height: vert.length,
  };
}
