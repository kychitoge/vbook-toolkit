/**
 * Constants and render-budget helpers for vBook Skin Level 2 `group` layers (§6.6).
 */
export const MAX_GROUP_DEPTH = 4;
export const MAX_GROUP_CHILDREN = 64;
export const MAX_GROUP_REPEAT = 32;
export const MAX_GROUP_DRAWN = 256;
export const MAX_PAGE_DRAWN = 512;

export interface RenderBudget {
  pageDrawn: number;
}

export interface GroupCounter {
  drawn: number;
}

export function createRenderBudget(): RenderBudget {
  return { pageDrawn: 0 };
}

/**
 * Attempt to consume 1 drawn-layer slot from the page budget and all active ancestor
 * group budgets (§6.6: 256 layers per group, 512 layers per page).
 */
export function consumeLayerBudget(
  pageBudget: RenderBudget,
  groupCounters: GroupCounter[] = []
): boolean {
  if (pageBudget.pageDrawn >= MAX_PAGE_DRAWN) return false;
  for (const gc of groupCounters) {
    if (gc.drawn >= MAX_GROUP_DRAWN) return false;
  }
  pageBudget.pageDrawn += 1;
  for (const gc of groupCounters) {
    gc.drawn += 1;
  }
  return true;
}

/**
 * Normalize and clamp `group.repeat` (§6.6: up to 32 copies).
 * Returns 0 when repeat <= 0 (nothing drawn).
 */
export function clampGroupRepeat(rawRepeat: number): number {
  if (!Number.isFinite(rawRepeat)) return 1;
  const n = Math.floor(rawRepeat);
  if (n <= 0) return 0;
  return Math.min(MAX_GROUP_REPEAT, n);
}
