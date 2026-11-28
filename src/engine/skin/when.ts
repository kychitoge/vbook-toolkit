import { ExprContext, WhenCondition } from './types';
import { evalBooleanExpr } from './expression';

export interface WhenContext {
  first: boolean;
  dark: boolean;
  /** Minutes since midnight [0..1439], or null if no clock is available */
  minute: number | null;
  /** Level 2: expression context for evaluating `when.if` */
  exprCtx?: ExprContext;
}

export function parseTimeHHMM(str: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(str.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (!Number.isInteger(h) || !Number.isInteger(min) || h < 0 || h > 23 || min < 0 || min > 59) {
    return null;
  }
  return h * 60 + min;
}

/**
 * Check if `minute` falls within `"HH:mm-HH:mm"`.
 * Wraps midnight if end < start (e.g. "20:00-05:30").
 * Interval is [start, end) when start !== end.
 */
export function matchTimeRange(rangeStr: string, minute: number | null): boolean {
  if (minute === null) return false;
  const parts = rangeStr.split('-');
  if (parts.length !== 2) return false;
  const start = parseTimeHHMM(parts[0]);
  const end = parseTimeHHMM(parts[1]);
  if (start === null || end === null) return false;

  const m = ((minute % 1440) + 1440) % 1440;
  if (start === end) return true;
  if (start < end) {
    return m >= start && m < end;
  }
  // Wraps midnight
  return m >= start || m < end;
}

/**
 * Evaluate `when` condition (§6): all given fields must hold.
 */
export function matchWhen(when: WhenCondition | undefined, ctx: WhenContext): boolean {
  if (!when) return true;

  if (when.pages !== undefined) {
    if (when.pages === 'first' && !ctx.first) return false;
    if (when.pages === 'other' && ctx.first) return false;
    if (when.pages !== 'first' && when.pages !== 'other') return false;
  }

  if (typeof when.dark === 'boolean') {
    if (when.dark !== ctx.dark) return false;
  }

  if (typeof when.time === 'string') {
    if (!matchTimeRange(when.time, ctx.minute)) return false;
  }

  if (typeof when.if === 'string') {
    if (!ctx.exprCtx) return false;
    if (!evalBooleanExpr(when.if, ctx.exprCtx)) return false;
  }

  return true;
}
