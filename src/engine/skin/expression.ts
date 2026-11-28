import { ExprContext, ExprNum } from './types';

export type ExprValue = string | number | boolean;

const MAX_EXPR_LENGTH = 512;

type TokenType =
  | 'num'
  | 'str'
  | 'bool'
  | 'id'
  | 'op'
  | 'lparen'
  | 'rparen'
  | 'comma'
  | 'qmark'
  | 'colon'
  | 'eof';

interface Token {
  type: TokenType;
  value: string;
}

class ExprError extends Error {}

function tokenize(src: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const n = src.length;

  while (i < n) {
    const ch = src[i];
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
      i++;
      continue;
    }

    // Numbers: 123 or 12.34 or .5
    if ((ch >= '0' && ch <= '9') || (ch === '.' && i + 1 < n && src[i + 1] >= '0' && src[i + 1] <= '9')) {
      const start = i;
      let hasDot = false;
      while (i < n) {
        const c = src[i];
        if (c >= '0' && c <= '9') {
          i++;
        } else if (c === '.' && !hasDot) {
          hasDot = true;
          i++;
        } else {
          break;
        }
      }
      tokens.push({ type: 'num', value: src.slice(start, i) });
      continue;
    }

    // Strings: '...' or "..."
    if (ch === "'" || ch === '"') {
      const quote = ch;
      i++;
      let out = '';
      let closed = false;
      while (i < n) {
        const c = src[i];
        if (c === '\\' && i + 1 < n) {
          const next = src[i + 1];
          if (next === 'n') out += '\n';
          else if (next === 't') out += '\t';
          else out += next;
          i += 2;
        } else if (c === quote) {
          closed = true;
          i++;
          break;
        } else {
          out += c;
          i++;
        }
      }
      if (!closed) throw new ExprError('Unterminated string');
      tokens.push({ type: 'str', value: out });
      continue;
    }

    // Two-char operators
    const two = src.slice(i, i + 2);
    if (two === '==' || two === '!=' || two === '<=' || two === '>=' || two === '&&' || two === '||') {
      tokens.push({ type: 'op', value: two });
      i += 2;
      continue;
    }

    // Single-char punctuation & operators
    if (ch === '(') {
      tokens.push({ type: 'lparen', value: ch });
      i++;
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'rparen', value: ch });
      i++;
      continue;
    }
    if (ch === ',') {
      tokens.push({ type: 'comma', value: ch });
      i++;
      continue;
    }
    if (ch === '?') {
      tokens.push({ type: 'qmark', value: ch });
      i++;
      continue;
    }
    if (ch === ':') {
      tokens.push({ type: 'colon', value: ch });
      i++;
      continue;
    }
    if ('+-*/%<>!'.includes(ch)) {
      tokens.push({ type: 'op', value: ch });
      i++;
      continue;
    }

    // Identifiers (allow single dot for known flat names like book.name)
    if ((ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || ch === '_') {
      const start = i;
      while (i < n) {
        const c = src[i];
        if (
          (c >= 'a' && c <= 'z') ||
          (c >= 'A' && c <= 'Z') ||
          (c >= '0' && c <= '9') ||
          c === '_' ||
          c === '.'
        ) {
          i++;
        } else {
          break;
        }
      }
      const word = src.slice(start, i);
      if (word === 'true' || word === 'false') {
        tokens.push({ type: 'bool', value: word });
      } else {
        tokens.push({ type: 'id', value: word });
      }
      continue;
    }

    throw new ExprError(`Unexpected char: ${ch}`);
  }

  tokens.push({ type: 'eof', value: '' });
  return tokens;
}

function lookupVariable(name: string, ctx: ExprContext): ExprValue {
  switch (name) {
    case 'book.name':
      return ctx.bookName;
    case 'chapter.title':
      return ctx.chapterTitle;
    case 'chapter.index':
      return ctx.chapterIndex;
    case 'chapter.count':
      return ctx.chapterCount;
    case 'page.index':
      return ctx.pageIndex;
    case 'page.count':
      return ctx.pageCount;
    case 'chapter.progress':
      return ctx.chapterProgress;
    case 'book.progress':
      return ctx.bookProgress;
    case 'chapterSeed':
      return ctx.chapterSeed;
    case 'first':
      return ctx.first;
    case 'dark':
      return ctx.dark;
    case 'time.hour':
      return ctx.timeHour;
    case 'time.minute':
      return ctx.timeMinute;
    case 'dayProgress':
      return ctx.dayProgress;
    case 'phase':
      return ctx.phase;
    case 'time.text': {
      if (typeof ctx.timeText === 'string') return ctx.timeText;
      const m = ((Math.trunc(ctx.timeMinute) % 1440) + 1440) % 1440;
      const hh = String(Math.floor(m / 60)).padStart(2, '0');
      const mm = String(m % 60).padStart(2, '0');
      return `${hh}:${mm}`;
    }
    case 'battery': {
      if (
        typeof ctx.battery === 'number' &&
        Number.isFinite(ctx.battery) &&
        ctx.battery >= 0 &&
        ctx.battery <= 100
      ) {
        return ctx.battery;
      }
      return '';
    }
    case 'i': {
      if (typeof ctx.i === 'number' && Number.isFinite(ctx.i)) return ctx.i;
      throw new ExprError('Variable i is only available inside a group');
    }
    case 'n': {
      if (typeof ctx.n === 'number' && Number.isFinite(ctx.n)) return ctx.n;
      throw new ExprError('Variable n is only available inside a group');
    }
    default:
      throw new ExprError(`Unknown variable: ${name}`);
  }
}

function toNum(v: ExprValue): number {
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) throw new ExprError('Non-finite number');
    return v;
  }
  if (typeof v === 'boolean') return v ? 1 : 0;
  const n = Number(v);
  if (!Number.isFinite(n)) throw new ExprError('NaN');
  return n;
}

function toBool(v: ExprValue): boolean {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v !== 0 && !Number.isNaN(v);
  return v.length > 0;
}

function toRoman(num: number): string {
  const n = Math.trunc(num);
  if (!Number.isFinite(n) || n < 1 || n > 3999) return '';
  const table: [number, string][] = [
    [1000, 'M'],
    [900, 'CM'],
    [500, 'D'],
    [400, 'CD'],
    [100, 'C'],
    [90, 'XC'],
    [50, 'L'],
    [40, 'XL'],
    [10, 'X'],
    [9, 'IX'],
    [5, 'V'],
    [4, 'IV'],
    [1, 'I'],
  ];
  let rem = n;
  let res = '';
  for (const [val, sym] of table) {
    while (rem >= val) {
      res += sym;
      rem -= val;
    }
  }
  return res;
}

function callFunction(name: string, args: ExprValue[]): ExprValue {
  switch (name) {
    case 'percent': {
      if (args.length < 1) throw new ExprError('percent args');
      const v = toNum(args[0]) * 100;
      const rounded = Number(v.toFixed(1));
      return `${rounded}%`;
    }
    case 'roman': {
      if (args.length < 1) throw new ExprError('roman args');
      return toRoman(toNum(args[0]));
    }
    case 'pad': {
      if (args.length < 2) throw new ExprError('pad args');
      const n = Math.trunc(toNum(args[0]));
      const w = Math.max(0, Math.min(32, Math.trunc(toNum(args[1]))));
      if (n < 0) {
        return '-' + String(Math.abs(n)).padStart(Math.max(0, w - 1), '0');
      }
      return String(n).padStart(w, '0');
    }
    case 'upper': {
      if (args.length < 1) throw new ExprError('upper args');
      return String(args[0]).toUpperCase();
    }
    case 'pick': {
      if (args.length < 2) throw new ExprError('pick args');
      const idx = Math.trunc(toNum(args[0]));
      const choices = args.slice(1);
      const wrapped = ((idx % choices.length) + choices.length) % choices.length;
      return choices[wrapped];
    }
    case 'if': {
      if (args.length < 3) throw new ExprError('if args');
      return toBool(args[0]) ? args[1] : args[2];
    }
    case 'min': {
      if (args.length < 1) throw new ExprError('min args');
      return Math.min(...args.map(toNum));
    }
    case 'max': {
      if (args.length < 1) throw new ExprError('max args');
      return Math.max(...args.map(toNum));
    }
    case 'clamp': {
      if (args.length < 3) throw new ExprError('clamp args');
      const x = toNum(args[0]);
      const lo = toNum(args[1]);
      const hi = toNum(args[2]);
      return Math.min(Math.max(x, lo), hi);
    }
    case 'lerp': {
      if (args.length < 3) throw new ExprError('lerp args');
      const a = toNum(args[0]);
      const b = toNum(args[1]);
      const t = toNum(args[2]);
      return a + (b - a) * t;
    }
    case 'floor': {
      if (args.length < 1) throw new ExprError('floor args');
      return Math.floor(toNum(args[0]));
    }
    case 'round': {
      if (args.length < 1) throw new ExprError('round args');
      return Math.round(toNum(args[0]));
    }
    case 'abs': {
      if (args.length < 1) throw new ExprError('abs args');
      return Math.abs(toNum(args[0]));
    }
    case 'sin': {
      if (args.length < 1) throw new ExprError('sin args');
      return Math.sin(toNum(args[0]));
    }
    default:
      throw new ExprError(`Unknown function: ${name}`);
  }
}

class Parser {
  private pos = 0;

  constructor(private readonly tokens: Token[], private readonly ctx: ExprContext) {}

  private peek(): Token {
    return this.tokens[this.pos];
  }

  private consume(): Token {
    return this.tokens[this.pos++];
  }

  private matchOp(ops: string[]): string | null {
    const t = this.peek();
    if (t.type === 'op' && ops.includes(t.value)) {
      this.pos++;
      return t.value;
    }
    return null;
  }

  parse(): ExprValue {
    const val = this.parseTernary(true);
    if (this.peek().type !== 'eof') {
      throw new ExprError('Trailing tokens');
    }
    return val;
  }

  private parseTernary(active: boolean): ExprValue {
    const cond = this.parseOr(active);
    if (this.peek().type === 'qmark') {
      this.consume();
      const takeTrue = active && toBool(cond);
      const whenTrue = this.parseTernary(takeTrue);
      if (this.peek().type !== 'colon') {
        throw new ExprError('Expected :');
      }
      this.consume();
      const whenFalse = this.parseTernary(active && !takeTrue);
      if (!active) return false;
      return toBool(cond) ? whenTrue : whenFalse;
    }
    return cond;
  }

  private parseOr(active: boolean): ExprValue {
    let left = this.parseAnd(active);
    while (this.matchOp(['||'])) {
      const needRight = active && !toBool(left);
      const right = this.parseAnd(needRight);
      if (active) {
        left = toBool(left) || toBool(right);
      }
    }
    return left;
  }

  private parseAnd(active: boolean): ExprValue {
    let left = this.parseEquality(active);
    while (this.matchOp(['&&'])) {
      const needRight = active && toBool(left);
      const right = this.parseEquality(needRight);
      if (active) {
        left = toBool(left) && toBool(right);
      }
    }
    return left;
  }

  private parseEquality(active: boolean): ExprValue {
    let left = this.parseComparison(active);
    let op: string | null;
    while ((op = this.matchOp(['==', '!=']))) {
      const right = this.parseComparison(active);
      if (active) {
        const eq = left === right;
        left = op === '==' ? eq : !eq;
      }
    }
    return left;
  }

  private parseComparison(active: boolean): ExprValue {
    let left = this.parseAdditive(active);
    let op: string | null;
    while ((op = this.matchOp(['<', '<=', '>', '>=']))) {
      const right = this.parseAdditive(active);
      if (active) {
        const l = toNum(left);
        const r = toNum(right);
        if (op === '<') left = l < r;
        else if (op === '<=') left = l <= r;
        else if (op === '>') left = l > r;
        else left = l >= r;
      }
    }
    return left;
  }

  private parseAdditive(active: boolean): ExprValue {
    let left = this.parseMultiplicative(active);
    let op: string | null;
    while ((op = this.matchOp(['+', '-']))) {
      const right = this.parseMultiplicative(active);
      if (active) {
        if (op === '+') {
          if (typeof left === 'string' || typeof right === 'string') {
            left = String(left) + String(right);
          } else {
            left = toNum(left) + toNum(right);
          }
        } else {
          left = toNum(left) - toNum(right);
        }
      }
    }
    return left;
  }

  private parseMultiplicative(active: boolean): ExprValue {
    let left = this.parseUnary(active);
    let op: string | null;
    while ((op = this.matchOp(['*', '/', '%']))) {
      const right = this.parseUnary(active);
      if (active) {
        const l = toNum(left);
        const r = toNum(right);
        if (op === '*') left = l * r;
        else if (op === '/') {
          if (r === 0) throw new ExprError('Division by zero');
          left = l / r;
        } else {
          if (r === 0) throw new ExprError('Modulo by zero');
          left = l % r;
        }
      }
    }
    return left;
  }

  private parseUnary(active: boolean): ExprValue {
    const op = this.matchOp(['!', '-', '+']);
    if (op === '!') {
      const v = this.parseUnary(active);
      return active ? !toBool(v) : false;
    }
    if (op === '-') {
      const v = this.parseUnary(active);
      return active ? -toNum(v) : 0;
    }
    if (op === '+') {
      const v = this.parseUnary(active);
      return active ? +toNum(v) : 0;
    }
    return this.parsePrimary(active);
  }

  private parsePrimary(active: boolean): ExprValue {
    const t = this.peek();
    if (t.type === 'num') {
      this.consume();
      return Number(t.value);
    }
    if (t.type === 'str') {
      this.consume();
      return t.value;
    }
    if (t.type === 'bool') {
      this.consume();
      return t.value === 'true';
    }
    if (t.type === 'lparen') {
      this.consume();
      const inner = this.parseTernary(active);
      if (this.peek().type !== 'rparen') {
        throw new ExprError('Expected )');
      }
      this.consume();
      return inner;
    }
    if (t.type === 'id') {
      this.consume();
      if (this.peek().type === 'lparen') {
        if (t.value.includes('.')) {
          throw new ExprError('Invalid function name');
        }
        this.consume(); // '('
        const args: ExprValue[] = [];
        if (this.peek().type !== 'rparen') {
          args.push(this.parseTernary(active));
          while (this.peek().type === 'comma') {
            this.consume();
            args.push(this.parseTernary(active));
          }
        }
        if (this.peek().type !== 'rparen') {
          throw new ExprError('Expected )');
        }
        this.consume();
        return active ? callFunction(t.value, args) : 0;
      }
      return active ? lookupVariable(t.value, this.ctx) : 0;
    }
    throw new ExprError(`Unexpected token: ${t.type}`);
  }
}

/**
 * Safely evaluate a vBook skin expression (§7). Never throws; returns `fallback` on error.
 */
export function evaluateExpr(
  src: string,
  ctx: ExprContext,
  fallback: ExprValue = ''
): ExprValue {
  if (typeof src !== 'string' || src.length === 0 || src.length > MAX_EXPR_LENGTH) {
    return fallback;
  }
  try {
    const tokens = tokenize(src);
    const parser = new Parser(tokens, ctx);
    const res = parser.parse();
    if (typeof res === 'number' && !Number.isFinite(res)) {
      return fallback;
    }
    return res;
  } catch {
    return fallback;
  }
}

export function evaluateNumber(
  exprOrNum: string | number | undefined,
  ctx: ExprContext,
  fallback = 0
): number {
  if (typeof exprOrNum === 'number') {
    return Number.isFinite(exprOrNum) ? exprOrNum : fallback;
  }
  if (typeof exprOrNum !== 'string') return fallback;
  const src = unwrapSingleExpr(exprOrNum) ?? exprOrNum;
  const v = evaluateExpr(src, ctx, fallback);
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

/**
 * Unwrap a single `{expr}` string (allowing surrounding whitespace).
 * Returns null if the string is not a single balanced `{...}` wrapper.
 */
export function unwrapSingleExpr(str: string): string | null {
  if (typeof str !== 'string') return null;
  const trimmed = str.trim();
  if (trimmed.length < 2 || trimmed[0] !== '{' || trimmed[trimmed.length - 1] !== '}') {
    return null;
  }
  let inQuote: string | null = null;
  for (let i = 1; i < trimmed.length - 1; i++) {
    const c = trimmed[i];
    if (inQuote) {
      if (c === '\\' && i + 1 < trimmed.length - 1) {
        i++;
        continue;
      }
      if (c === inQuote) inQuote = null;
    } else {
      if (c === "'" || c === '"') {
        inQuote = c;
      } else if (c === '}') {
        // Closed before the end -> multiple expressions or trailing content
        return null;
      }
    }
  }
  if (inQuote !== null) return null;
  return trimmed.slice(1, -1);
}

/**
 * Evaluate a §7.1 numeric field (plain number or single `{...}` expression).
 * Falls back to `fallback` on bad syntax or non-numeric result.
 */
export function evalNumericField(
  val: ExprNum | undefined,
  ctx: ExprContext,
  fallback: number
): number {
  if (typeof val === 'number') {
    return Number.isFinite(val) ? val : fallback;
  }
  if (typeof val !== 'string') return fallback;
  const inner = unwrapSingleExpr(val);
  if (inner === null) return fallback;
  const res = evaluateExpr(inner, ctx, Number.NaN);
  return typeof res === 'number' && Number.isFinite(res) ? res : fallback;
}

/**
 * Evaluate an optional §7.1 numeric field (such as `rect` sides or `set.highlight`).
 * Returns `undefined` when omitted, null, invalid syntax, or non-numeric.
 */
export function evalOptionalNumericField(
  val: ExprNum | null | undefined,
  ctx: ExprContext
): number | undefined {
  if (val === null || val === undefined) return undefined;
  if (typeof val === 'number') {
    return Number.isFinite(val) ? val : undefined;
  }
  if (typeof val !== 'string') return undefined;
  const inner = unwrapSingleExpr(val);
  if (inner === null) return undefined;
  const res = evaluateExpr(inner, ctx, Number.NaN);
  return typeof res === 'number' && Number.isFinite(res) ? res : undefined;
}

/**
 * Evaluate a §7.1 string field (`fill`, `fillEnd`, `stroke`, `color`, `src`, `set`, `gradient`).
 * Renders `{...}` template placeholders when present.
 */
export function evalStringField(
  val: string | undefined,
  ctx: ExprContext
): string | undefined {
  if (typeof val !== 'string') return undefined;
  if (val.includes('{')) {
    return renderTemplate(val, ctx);
  }
  return val;
}

/**
 * Evaluate a boolean condition expression (such as `when.if`).
 * Accepts either `"{expr}"` or bare `"expr"`. Returns `false` on error.
 */
export function evalBooleanExpr(expr: string, ctx: ExprContext): boolean {
  if (typeof expr !== 'string') return false;
  const trimmed = expr.trim();
  if (!trimmed) return false;
  const inner = unwrapSingleExpr(trimmed) ?? trimmed;
  const res = evaluateExpr(inner, ctx, false);
  return toBool(res);
}

/**
 * Render a text template containing `{expression}` placeholders (§6.4).
 */
export function renderTemplate(tpl: string, ctx: ExprContext): string {
  if (typeof tpl !== 'string') return '';
  let out = '';
  let i = 0;
  const n = tpl.length;

  while (i < n) {
    if (tpl[i] === '{') {
      // Find matching '}' respecting string literals
      let j = i + 1;
      let inQuote: string | null = null;
      let foundClose = false;
      while (j < n) {
        const c = tpl[j];
        if (inQuote) {
          if (c === '\\' && j + 1 < n) {
            j += 2;
            continue;
          }
          if (c === inQuote) inQuote = null;
        } else {
          if (c === "'" || c === '"') inQuote = c;
          else if (c === '}') {
            foundClose = true;
            break;
          }
        }
        j++;
      }
      if (!foundClose) {
        out += tpl.slice(i);
        break;
      }
      const exprSrc = tpl.slice(i + 1, j);
      const val = evaluateExpr(exprSrc, ctx, '');
      out += String(val);
      i = j + 1;
    } else {
      out += tpl[i];
      i++;
    }
  }
  return out;
}
