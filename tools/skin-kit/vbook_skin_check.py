#!/usr/bin/env python3
"""
vBook Reader Skin Validator, Renderer & Packager (Level 2 / minApp <= 2).

Tier 1 (100% Python 3.10+ stdlib — zero third-party dependencies):
  - check <folder_or_zip> [--json]
  - pack <folder> <out.zip>

Tier 2 (Lazy Pillow/PIL import — only required when running render/preview):
  - render <folder> --out <dir>
  - preview <folder> [--out preview.jpg]
"""

from __future__ import annotations

import argparse
import io
import json
import math
import os
import re
import sys
import zipfile
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable

# --- Constants (§2, §3, §6.6) ---
MAX_ZIP_BYTES = 32 * 1024 * 1024        # 32 MB
MAX_UNPACKED_BYTES = 128 * 1024 * 1024  # 128 MB
RECOMMENDED_BYTES = 150 * 1024          # 150 KB
MAX_SUPPORTED_MIN_APP = 2
MAX_GROUP_DEPTH = 4
MAX_GROUP_CHILDREN = 64
MAX_GROUP_REPEAT = 32
MAX_GROUP_DRAWN = 256
MAX_TOTAL_DRAWN = 512
MAX_EXPR_LEN = 512
MIN_WCAG_CONTRAST = 4.5
LIGHT_BG_LUMINANCE = 0.4
MIN_TOP_TEXT_OFFSET = 14

ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,64}$")
TIME_HHMM_RE = re.compile(r"^(\d{1,2}):(\d{2})$")
HEX_6_RE = re.compile(r"^[0-9a-fA-F]{6}$")
HEX_8_RE = re.compile(r"^[0-9a-fA-F]{8}$")
L2_TIME_TEXT_RE = re.compile(r"\btime\.text\b")
L2_BATTERY_RE = re.compile(r"\bbattery\b")

SUPPORTED_LAYER_TYPES = {"image", "set", "text", "shape", "texture", "group"}
DEFAULT_TOKENS = {"background": "#f4efe4", "text": "#2a2420"}

DYNAMIC_NUM_FIELDS = (
    "opacity", "size", "weight", "letterSpacing", "maxLines", "strokeWidth",
    "radius", "gap", "dim", "highlight", "count", "rotate", "scale",
    "translateX", "translateY", "repeat",
)
DYNAMIC_RECT_FIELDS = ("left", "right", "top", "bottom", "width", "height")
DYNAMIC_STR_FIELDS = ("color", "fill", "fillEnd", "stroke", "src", "set", "gradient")

PACK_EXCLUDE_NAMES = {".DS_Store", "Thumbs.db", ".git", "__pycache__", ".gitignore"}
PACK_EXCLUDE_SUFFIXES = (".pyc", ".pyo")


# --- Safe Path Helpers (§2) ---

def normalize_safe_path(raw: Any) -> str | None:
    """Validate and normalize a relative asset path. Rejects absolute, '..', ':', '\\'."""
    if not isinstance(raw, str):
        return None
    trimmed = raw.strip()
    if not trimmed:
        return None
    if trimmed.startswith("/") or ":" in trimmed or "\\" in trimmed:
        return None
    segments = trimmed.split("/")
    if any(seg in ("", "..") for seg in segments):
        return None
    normalized = [seg for seg in segments if seg != "."]
    if not normalized:
        return None
    return "/".join(normalized)


def is_safe_zip_member(name: str) -> bool:
    """Check raw zip entry name for path traversal or unsafe characters."""
    if not name or name.startswith("/") or name.startswith("\\"):
        return False
    if "\\" in name or ":" in name:
        return False
    parts = [p for p in name.split("/") if p != ""]
    if any(p == ".." for p in parts):
        return False
    return True


def has_expr_braces(val: Any) -> bool:
    return isinstance(val, str) and "{" in val and "}" in val


# --- Color, Oklab & WCAG Contrast (§5) ---

@dataclass(frozen=True)
class RGBA:
    r: int
    g: int
    b: int
    a: float = 1.0


def clamp(v: float, lo: float, hi: float) -> float:
    return lo if v < lo else (hi if v > hi else v)


def parse_hex_color(s: str) -> RGBA | None:
    t = s.strip()
    if not t.startswith("#"):
        return None
    body = t[1:]
    if len(body) == 6 and HEX_6_RE.match(body):
        return RGBA(int(body[0:2], 16), int(body[2:4], 16), int(body[4:6], 16), 1.0)
    if len(body) == 8 and HEX_8_RE.match(body):
        return RGBA(
            int(body[0:2], 16),
            int(body[2:4], 16),
            int(body[4:6], 16),
            int(body[6:8], 16) / 255.0,
        )
    return None


def srgb_to_linear(c255: int) -> float:
    c = c255 / 255.0
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def linear_to_srgb(c: float) -> int:
    cl = clamp(c, 0.0, 1.0)
    v = 12.92 * cl if cl <= 0.0031308 else 1.055 * (cl ** (1.0 / 2.4)) - 0.055
    return int(round(clamp(v * 255.0, 0.0, 255.0)))


def _cbrt(x: float) -> float:
    return math.copysign(abs(x) ** (1.0 / 3.0), x)


def rgba_to_oklab(c: RGBA) -> tuple[float, float, float, float]:
    r = srgb_to_linear(c.r)
    g = srgb_to_linear(c.g)
    b = srgb_to_linear(c.b)
    l = _cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
    m = _cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
    s = _cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
    L = 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s
    A = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s
    B = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s
    return (L, A, B, c.a)


def oklab_to_rgba(L: float, A: float, B: float, alpha: float) -> RGBA:
    l_ = L + 0.3963377774 * A + 0.2158037573 * B
    m_ = L - 0.1055613458 * A - 0.0638541728 * B
    s_ = L - 0.0894841775 * A - 1.2914855480 * B
    l = l_ * l_ * l_
    m = m_ * m_ * m_
    s = s_ * s_ * s_
    r = +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s
    g = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s
    b = -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s
    return RGBA(linear_to_srgb(r), linear_to_srgb(g), linear_to_srgb(b), clamp(alpha, 0.0, 1.0))


def blend_oklab(c1: RGBA, c2: RGBA, t: float) -> RGBA:
    k = clamp(t, 0.0, 1.0)
    if k <= 0.0:
        return c1
    if k >= 1.0:
        return c2
    L1, a1, b1, al1 = rgba_to_oklab(c1)
    L2, a2, b2, al2 = rgba_to_oklab(c2)
    return oklab_to_rgba(
        L1 + (L2 - L1) * k,
        a1 + (a2 - a1) * k,
        b1 + (b2 - b1) * k,
        al1 + (al2 - al1) * k,
    )


def relative_luminance(c: RGBA) -> float:
    return 0.2126 * srgb_to_linear(c.r) + 0.7152 * srgb_to_linear(c.g) + 0.0722 * srgb_to_linear(c.b)


def composite_over(fg: RGBA, bg: RGBA) -> RGBA:
    if fg.a >= 0.999:
        return fg
    a = fg.a
    return RGBA(
        int(round(fg.r * a + bg.r * (1.0 - a))),
        int(round(fg.g * a + bg.g * (1.0 - a))),
        int(round(fg.b * a + bg.b * (1.0 - a))),
        1.0,
    )


def contrast_ratio(c1: RGBA, c2: RGBA) -> float:
    eff1 = composite_over(c1, c2) if (c1.a < 0.999 and c2.a >= 0.999) else c1
    l1 = relative_luminance(eff1)
    l2 = relative_luminance(c2)
    hi, lo = (l1, l2) if l1 >= l2 else (l2, l1)
    return (hi + 0.05) / (lo + 0.05)


def rgba_to_hex(c: RGBA) -> str:
    if c.a >= 0.999:
        return f"#{c.r:02x}{c.g:02x}{c.b:02x}"
    a_byte = int(round(clamp(c.a * 255.0, 0.0, 255.0)))
    return f"#{c.r:02x}{c.g:02x}{c.b:02x}{a_byte:02x}"


def resolve_color(
    value: Any,
    tokens: dict[str, str],
    depth: int = 0,
    eink: bool = False,
) -> RGBA | None:
    if not isinstance(value, str) or depth > 5:
        return None
    raw = value.strip()
    if not raw:
        return None
    if raw.lower() == "transparent":
        return RGBA(0, 0, 0, 0.0)

    opacity_mult = 1.0
    if "@" in raw:
        base_part, pct_part = raw.rsplit("@", 1)
        pct_str = pct_part.strip()
        if pct_str.endswith("%"):
            try:
                pct = float(pct_str[:-1])
                opacity_mult = clamp(pct / 100.0, 0.0, 1.0)
                raw = base_part.strip()
            except ValueError:
                pass

    parsed: RGBA | None = None
    if raw.startswith("#"):
        parsed = parse_hex_color(raw)
    elif raw in tokens:
        if depth >= 5:
            return None
        parsed = resolve_color(tokens[raw], tokens, depth + 1, False)

    if parsed is None:
        return None

    result = RGBA(parsed.r, parsed.g, parsed.b, clamp(parsed.a * opacity_mult, 0.0, 1.0))
    if eink:
        lum = relative_luminance(result)
        return RGBA(255, 255, 255, result.a) if lum > 0.45 else RGBA(0, 0, 0, result.a)
    return result


# --- Time & When (§5, §6) ---

def parse_time_hhmm(s: Any) -> int | None:
    if not isinstance(s, str):
        return None
    m = TIME_HHMM_RE.match(s.strip())
    if not m:
        return None
    h, mn = int(m.group(1)), int(m.group(2))
    if not (0 <= h <= 23 and 0 <= mn <= 59):
        return None
    return h * 60 + mn


def format_minute_hhmm(minute: float) -> str:
    m = int(round(minute)) % 1440
    return f"{m // 60:02d}:{m % 60:02d}"


def quantize_minute_15(minute: int) -> int:
    m = minute % 1440
    return (m // 15) * 15


def match_time_range(range_str: str, minute: int | None) -> bool:
    if minute is None or "-" not in range_str:
        return False
    parts = range_str.split("-")
    if len(parts) != 2:
        return False
    start = parse_time_hhmm(parts[0])
    end = parse_time_hhmm(parts[1])
    if start is None or end is None:
        return False
    m = minute % 1440
    if start == end:
        return True
    if start < end:
        return start <= m < end
    return m >= start or m < end


# --- Safe Recursive-Descent Expression Evaluator (§7 — ZERO eval/exec) ---

def _to_roman(n: int) -> str:
    if not (1 <= n <= 3999):
        return str(n)
    vals = [
        (1000, "M"), (900, "CM"), (500, "D"), (400, "CD"),
        (100, "C"), (90, "XC"), (50, "L"), (40, "XL"),
        (10, "X"), (9, "IX"), (5, "V"), (4, "IV"), (1, "I"),
    ]
    out: list[str] = []
    rem = n
    for v, sym in vals:
        while rem >= v:
            out.append(sym)
            rem -= v
    return "".join(out)


def _to_bool(v: Any) -> bool:
    if isinstance(v, bool):
        return v
    if isinstance(v, (int, float)):
        return v != 0 and not math.isnan(v)
    if isinstance(v, str):
        return len(v) > 0 and v.lower() != "false"
    return bool(v)


def _to_num(v: Any) -> float:
    if isinstance(v, bool):
        return 1.0 if v else 0.0
    if isinstance(v, (int, float)):
        return float(v)
    if isinstance(v, str):
        try:
            return float(v)
        except ValueError:
            return 0.0
    return 0.0


def _fmt_val(v: Any) -> str:
    if v is None:
        return ""
    if isinstance(v, bool):
        return "true" if v else "false"
    if isinstance(v, float):
        if math.isnan(v) or math.isinf(v):
            return ""
        if v.is_integer():
            return str(int(v))
        return f"{v:.4g}"
    return str(v)


_TOK_RE = re.compile(
    r"\s*(?:"
    r"(?P<NUM>\d+(?:\.\d+)?)|"
    r"(?P<STR>'(?:\\.|[^'\\])*'|\"(?:\\.|[^\"\\])*\")|"
    r"(?P<OP>==|!=|<=|>=|&&|\|\||[+\-*/%<>!?:(),])|"
    r"(?P<IDENT>[A-Za-z_][A-Za-z0-9_.]*)"
    r")"
)


class _ExprParser:
    def __init__(self, tokens: list[tuple[str, str]], env: dict[str, Any]):
        self.tokens = tokens
        self.pos = 0
        self.env = env

    def peek(self) -> tuple[str, str] | None:
        return self.tokens[self.pos] if self.pos < len(self.tokens) else None

    def consume(self, expected_val: str | None = None) -> tuple[str, str]:
        tok = self.peek()
        if tok is None:
            raise ValueError("Unexpected end of expression")
        if expected_val is not None and tok[1] != expected_val:
            raise ValueError(f"Expected {expected_val}, got {tok[1]}")
        self.pos += 1
        return tok

    def parse(self) -> Any:
        val = self.parse_ternary()
        if self.pos != len(self.tokens):
            raise ValueError("Unexpected trailing token")
        return val

    def parse_ternary(self) -> Any:
        cond = self.parse_or()
        if self.peek() and self.peek()[1] == "?":
            self.consume("?")
            t_val = self.parse_ternary()
            self.consume(":")
            f_val = self.parse_ternary()
            return t_val if _to_bool(cond) else f_val
        return cond

    def parse_or(self) -> Any:
        left = self.parse_and()
        while self.peek() and self.peek()[1] == "||":
            self.consume("||")
            right = self.parse_and()
            left = _to_bool(left) or _to_bool(right)
        return left

    def parse_and(self) -> Any:
        left = self.parse_eq()
        while self.peek() and self.peek()[1] == "&&":
            self.consume("&&")
            right = self.parse_eq()
            left = _to_bool(left) and _to_bool(right)
        return left

    def parse_eq(self) -> Any:
        left = self.parse_cmp()
        while self.peek() and self.peek()[1] in ("==", "!="):
            op = self.consume()[1]
            right = self.parse_cmp()
            eq = left == right
            left = eq if op == "==" else (not eq)
        return left

    def parse_cmp(self) -> Any:
        left = self.parse_add()
        while self.peek() and self.peek()[1] in ("<", "<=", ">", ">="):
            op = self.consume()[1]
            right = self.parse_add()
            a, b = _to_num(left), _to_num(right)
            if op == "<":
                left = a < b
            elif op == "<=":
                left = a <= b
            elif op == ">":
                left = a > b
            else:
                left = a >= b
        return left

    def parse_add(self) -> Any:
        left = self.parse_mul()
        while self.peek() and self.peek()[1] in ("+", "-"):
            op = self.consume()[1]
            right = self.parse_mul()
            if op == "+":
                if isinstance(left, str) or isinstance(right, str):
                    left = _fmt_val(left) + _fmt_val(right)
                else:
                    left = _to_num(left) + _to_num(right)
            else:
                left = _to_num(left) - _to_num(right)
        return left

    def parse_mul(self) -> Any:
        left = self.parse_unary()
        while self.peek() and self.peek()[1] in ("*", "/", "%"):
            op = self.consume()[1]
            right = self.parse_unary()
            a, b = _to_num(left), _to_num(right)
            if op == "*":
                left = a * b
            elif op == "/":
                left = a / b if b != 0 else 0.0
            else:
                left = a % b if b != 0 else 0.0
        return left

    def parse_unary(self) -> Any:
        tok = self.peek()
        if tok and tok[1] == "!":
            self.consume("!")
            return not _to_bool(self.parse_unary())
        if tok and tok[1] == "-":
            self.consume("-")
            return -_to_num(self.parse_unary())
        if tok and tok[1] == "+":
            self.consume("+")
            return _to_num(self.parse_unary())
        return self.parse_primary()

    def parse_primary(self) -> Any:
        tok = self.peek()
        if tok is None:
            raise ValueError("Unexpected EOF")
        kind, val = tok
        if kind == "NUM":
            self.consume()
            return float(val) if "." in val else int(val)
        if kind == "STR":
            self.consume()
            inner = val[1:-1]
            return inner.replace("\\'", "'").replace('\\"', '"').replace("\\n", "\n")
        if kind == "OP" and val == "(":
            self.consume("(")
            res = self.parse_ternary()
            self.consume(")")
            return res
        if kind == "IDENT":
            self.consume()
            if val == "true":
                return True
            if val == "false":
                return False
            if self.peek() and self.peek()[1] == "(":
                self.consume("(")
                args: list[Any] = []
                if not (self.peek() and self.peek()[1] == ")"):
                    args.append(self.parse_ternary())
                    while self.peek() and self.peek()[1] == ",":
                        self.consume(",")
                        args.append(self.parse_ternary())
                self.consume(")")
                return self._call_fn(val, args)
            return self.env.get(val, "")
        raise ValueError(f"Unexpected token: {tok}")

    def _call_fn(self, name: str, args: list[Any]) -> Any:
        if name == "percent" and args:
            return f"{_to_num(args[0]) * 100.0:.1f}%"
        if name == "roman" and args:
            return _to_roman(int(round(_to_num(args[0]))))
        if name == "pad" and len(args) >= 2:
            w = max(0, int(_to_num(args[1])))
            return str(int(round(_to_num(args[0])))).zfill(w)
        if name == "upper" and args:
            return _fmt_val(args[0]).upper()
        if name == "pick" and len(args) >= 2:
            idx = int(math.floor(_to_num(args[0])))
            choices = args[1:]
            return choices[idx % len(choices)]
        if name == "if" and len(args) >= 3:
            return args[1] if _to_bool(args[0]) else args[2]
        if name == "min" and args:
            return min(_to_num(a) for a in args)
        if name == "max" and args:
            return max(_to_num(a) for a in args)
        if name == "clamp" and len(args) >= 3:
            return clamp(_to_num(args[0]), _to_num(args[1]), _to_num(args[2]))
        if name == "lerp" and len(args) >= 3:
            a, b, t = _to_num(args[0]), _to_num(args[1]), _to_num(args[2])
            return a + (b - a) * t
        if name == "floor" and args:
            return math.floor(_to_num(args[0]))
        if name == "round" and args:
            return round(_to_num(args[0]))
        if name == "abs" and args:
            return abs(_to_num(args[0]))
        if name == "sin" and args:
            return math.sin(_to_num(args[0]))
        return ""


def eval_expr(expr: str, env: dict[str, Any]) -> Any:
    s = expr.strip()
    if not s or len(s) > MAX_EXPR_LEN:
        return ""
    tokens: list[tuple[str, str]] = []
    pos = 0
    while pos < len(s):
        m = _TOK_RE.match(s, pos)
        if not m:
            return ""
        if m.end() == pos:
            return ""
        pos = m.end()
        kind = m.lastgroup
        if kind:
            tokens.append((kind, m.group(kind)))
    if not tokens:
        return ""
    try:
        return _ExprParser(tokens, env).parse()
    except Exception:
        return ""


def eval_template(template: str, env: dict[str, Any]) -> str:
    if "{" not in template:
        return template
    out: list[str] = []
    i = 0
    n = len(template)
    while i < n:
        ch = template[i]
        if ch == "{":
            end = template.find("}", i + 1)
            if end == -1:
                out.append(template[i:])
                break
            expr = template[i + 1 : end]
            out.append(_fmt_val(eval_expr(expr, env)))
            i = end + 1
        else:
            out.append(ch)
            i += 1
    return "".join(out)


def eval_expr_num(val: Any, env: dict[str, Any], default: float | None = None) -> float | None:
    if isinstance(val, bool):
        return default
    if isinstance(val, (int, float)):
        return float(val)
    if isinstance(val, str):
        s = val.strip()
        if s.startswith("{") and s.endswith("}"):
            res = eval_expr(s[1:-1], env)
            if isinstance(res, (int, float)) and not isinstance(res, bool):
                return float(res)
            try:
                return float(res)
            except (TypeError, ValueError):
                return default
        try:
            return float(s)
        except ValueError:
            return default
    return default


def match_when(when: Any, env: dict[str, Any], minute: int | None) -> bool:
    if not isinstance(when, dict):
        return True
    if "pages" in when and when["pages"] is not None:
        first = bool(env.get("first", False))
        if when["pages"] == "first" and not first:
            return False
        if when["pages"] == "other" and first:
            return False
        if when["pages"] not in ("first", "other"):
            return False
    if "dark" in when and isinstance(when["dark"], bool):
        if when["dark"] != bool(env.get("dark", False)):
            return False
    if "time" in when and isinstance(when["time"], str):
        if not match_time_range(when["time"], minute):
            return False
    if "if" in when and isinstance(when["if"], str):
        expr = when["if"].strip()
        if expr.startswith("{") and expr.endswith("}"):
            expr = expr[1:-1]
        if not _to_bool(eval_expr(expr, env)):
            return False
    return True


def resolve_tokens(
    skin: dict[str, Any],
    minute: int | None,
    dark: bool,
    env: dict[str, Any] | None = None,
) -> dict[str, str]:
    base: dict[str, str] = dict(DEFAULT_TOKENS)
    if isinstance(skin.get("tokens"), dict):
        for k, v in skin["tokens"].items():
            if isinstance(v, str):
                base[k] = v

    timeline = skin.get("timeline")
    if isinstance(timeline, list) and minute is not None:
        stops = []
        for s in timeline:
            if isinstance(s, dict):
                mn = parse_time_hhmm(s.get("at"))
                if mn is not None:
                    toks = {k: v for k, v in (s.get("tokens") or {}).items() if isinstance(v, str)}
                    stops.append((mn, toks))
        stops.sort(key=lambda x: x[0])
        if len(stops) == 1:
            base.update(stops[0][1])
        elif len(stops) > 1:
            m = quantize_minute_15(minute)
            prev_idx = len(stops) - 1
            next_idx = 0
            for idx, (sm, _) in enumerate(stops):
                if sm <= m:
                    prev_idx = idx
                    next_idx = (idx + 1) % len(stops)
            p_min, p_toks = stops[prev_idx]
            n_min, n_toks = stops[next_idx]
            span = (n_min - p_min) if n_min > p_min else (1440 - p_min + n_min)
            elapsed = (m - p_min) if m >= p_min else (1440 - p_min + m)
            t = clamp(elapsed / span, 0.0, 1.0) if span > 0 else 0.0

            p_map = {**base, **p_toks}
            n_map = {**base, **n_toks}
            for key in set(p_toks.keys()) | set(n_toks.keys()):
                c1 = resolve_color(p_map.get(key), p_map)
                c2 = resolve_color(n_map.get(key), n_map)
                if c1 and c2:
                    base[key] = rgba_to_hex(blend_oklab(c1, c2, t))
                elif t < 0.5 and key in p_toks:
                    base[key] = p_toks[key]
                elif key in n_toks:
                    base[key] = n_toks[key]

    palettes = skin.get("palettes")
    if isinstance(palettes, list):
        p_env = env if env is not None else {"first": False, "dark": dark}
        for p in palettes:
            if isinstance(p, dict) and match_when(p.get("when"), p_env, minute):
                for k, v in (p.get("tokens") or {}).items():
                    if isinstance(v, str):
                        base[k] = v

    return base


# --- Level 2 Feature Detection ---

def detect_level2_features(skin: dict[str, Any]) -> list[str]:
    features: set[str] = set()

    body = skin.get("body")
    if isinstance(body, dict) and "firstTop" in body and body["firstTop"] is not None:
        features.add("body.firstTop")

    def scan_expr(raw: Any) -> None:
        if isinstance(raw, str):
            if L2_TIME_TEXT_RE.search(raw):
                features.add("time.text")
            if L2_BATTERY_RE.search(raw):
                features.add("battery")

    def scan_template(raw: Any) -> None:
        if isinstance(raw, str) and "{" in raw:
            for m in re.finditer(r"\{([^}]*)\}", raw):
                scan_expr(m.group(1))

    palettes = skin.get("palettes")
    if isinstance(palettes, list):
        for p in palettes:
            if isinstance(p, dict):
                w = p.get("when")
                if isinstance(w, dict) and isinstance(w.get("if"), str) and w["if"].strip():
                    features.add("when.if")
                    scan_expr(w["if"])

    def scan_layers(layers: Any, depth: int = 0) -> None:
        if not isinstance(layers, list) or depth > 8:
            return
        for layer in layers:
            if not isinstance(layer, dict):
                continue
            if layer.get("type") == "group":
                features.add("group")
            w = layer.get("when")
            if isinstance(w, dict) and isinstance(w.get("if"), str) and w["if"].strip():
                features.add("when.if")
                scan_expr(w["if"])
            for f in DYNAMIC_NUM_FIELDS:
                if has_expr_braces(layer.get(f)):
                    features.add("§7.1 dynamic expressions")
                    scan_template(layer.get(f))
            rect = layer.get("rect")
            if isinstance(rect, dict):
                for side in DYNAMIC_RECT_FIELDS:
                    if has_expr_braces(rect.get(side)):
                        features.add("§7.1 dynamic expressions")
                        scan_template(rect.get(side))
            for f in DYNAMIC_STR_FIELDS:
                if has_expr_braces(layer.get(f)):
                    features.add("§7.1 dynamic expressions")
                    scan_template(layer.get(f))
            scan_template(layer.get("value"))
            for f in ("pick", "progress"):
                scan_expr(layer.get(f))
            if layer.get("type") == "group":
                scan_layers(layer.get("layers"), depth + 1)

    scan_layers(skin.get("layers"))
    return sorted(features)


# --- Package Loader (Folder or Zip) ---

@dataclass
class CheckResult:
    ok: bool
    skin_id: str | None = None
    min_app: int | None = None
    errors: list[str] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)
    zip_bytes: int | None = None
    unpacked_bytes: int = 0
    file_count: int = 0

    def to_dict(self) -> dict[str, Any]:
        return {
            "ok": self.ok,
            "id": self.skin_id,
            "minApp": self.min_app,
            "errors": self.errors,
            "warnings": self.warnings,
            "stats": {
                "zipBytes": self.zip_bytes,
                "unpackedBytes": self.unpacked_bytes,
                "files": self.file_count,
            },
        }


def _load_source(target: Path) -> tuple[dict[str, Any] | None, set[str], int | None, int, list[str]]:
    """
    Returns (skin_dict, relative_file_set, zip_bytes, unpacked_bytes, load_errors).
    """
    errors: list[str] = []
    files: set[str] = set()

    if not target.exists():
        return None, files, None, 0, [f"Path does not exist: {target}"]

    if target.is_dir():
        target_resolved = target.resolve()
        unpacked = 0
        for root, dirs, filenames in os.walk(target, followlinks=False):
            dirs[:] = [
                d for d in dirs
                if d not in PACK_EXCLUDE_NAMES and not (Path(root) / d).is_symlink()
            ]
            for fn in filenames:
                if fn in PACK_EXCLUDE_NAMES or fn.endswith(PACK_EXCLUDE_SUFFIXES):
                    continue
                full = Path(root) / fn
                if full.is_symlink():
                    continue
                try:
                    if not full.resolve().is_relative_to(target_resolved):
                        continue
                except OSError:
                    continue
                rel = full.relative_to(target).as_posix()
                files.add(rel)
                unpacked += full.stat().st_size
        if unpacked > MAX_UNPACKED_BYTES:
            errors.append(
                f"Unpacked size ({unpacked / 1024 / 1024:.1f} MB) exceeds 128 MB limit."
            )
        skin_path = target / "skin.json"
        if skin_path.is_symlink() or not skin_path.is_file():
            errors.append("Missing required skin.json at folder root.")
            return None, files, None, unpacked, errors
        try:
            skin = json.loads(skin_path.read_text(encoding="utf-8"))
        except Exception as exc:
            errors.append(f"Invalid JSON in skin.json: {exc}")
            return None, files, None, unpacked, errors
        return skin, files, None, unpacked, errors

    if target.is_file() and target.suffix.lower() == ".zip":
        zip_bytes = target.stat().st_size
        if zip_bytes > MAX_ZIP_BYTES:
            errors.append(
                f"Zip size ({zip_bytes / 1024 / 1024:.1f} MB) exceeds 32 MB limit."
            )
            return None, files, zip_bytes, 0, errors
        try:
            with zipfile.ZipFile(target, "r") as zf:
                infos = [i for i in zf.infolist() if not i.is_dir()]
                if not infos:
                    return None, files, zip_bytes, 0, ["Zip archive is empty."]

                unpacked = 0
                raw_names: list[str] = []
                for info in infos:
                    if not is_safe_zip_member(info.filename):
                        errors.append(f"Unsafe path in zip archive: {info.filename!r}")
                        continue
                    unpacked += info.file_size
                    raw_names.append(info.filename)

                if unpacked > MAX_UNPACKED_BYTES:
                    errors.append(
                        f"Declared unpacked size ({unpacked / 1024 / 1024:.1f} MB) exceeds 128 MB limit."
                    )
                    return None, files, zip_bytes, unpacked, errors

                prefix = ""
                if "skin.json" not in raw_names:
                    top_dirs = {n.split("/", 1)[0] if "/" in n else "" for n in raw_names}
                    if len(top_dirs) == 1:
                        only = next(iter(top_dirs))
                        if only and only not in (".", "..") and f"{only}/skin.json" in raw_names:
                            prefix = f"{only}/"

                skin_member = f"{prefix}skin.json"
                if skin_member not in raw_names:
                    errors.append("Missing skin.json at zip root or inside a single top-level folder.")
                    return None, files, zip_bytes, unpacked, errors

                for n in raw_names:
                    if n.startswith(prefix):
                        rel = n[len(prefix):]
                        if rel:
                            files.add(rel)

                with zf.open(skin_member) as fp:
                    raw_skin = fp.read(MAX_UNPACKED_BYTES + 1)
                if len(raw_skin) > MAX_UNPACKED_BYTES:
                    errors.append(
                        "Decompressed skin.json exceeds 128 MB unpacked size limit."
                    )
                    return None, files, zip_bytes, len(raw_skin), errors
                try:
                    skin = json.loads(raw_skin.decode("utf-8"))
                except Exception as exc:
                    errors.append(f"Invalid JSON in {skin_member}: {exc}")
                    return None, files, zip_bytes, unpacked, errors
                return skin, files, zip_bytes, unpacked, errors
        except zipfile.BadZipFile:
            return None, files, zip_bytes, 0, ["File is not a valid .zip archive."]

    return None, files, None, 0, [f"Unsupported input (expected folder or .zip): {target}"]


# --- Tier 1 Validator (`check`) ---

def check_skin(target: Path) -> CheckResult:
    skin, files, zip_bytes, unpacked_bytes, load_errors = _load_source(target)
    res = CheckResult(
        ok=False,
        errors=list(load_errors),
        warnings=[],
        zip_bytes=zip_bytes,
        unpacked_bytes=unpacked_bytes,
        file_count=len(files),
    )

    if skin is None:
        return res
    if not isinstance(skin, dict):
        res.errors.append("skin.json root must be a JSON object.")
        return res

    # Size recommendation (§2)
    size_ref = zip_bytes if zip_bytes is not None else unpacked_bytes
    if size_ref > RECOMMENDED_BYTES:
        res.warnings.append(
            f"Package is {size_ref / 1024:.0f} KB (spec recommends < 150 KB for fast mobile downloads)."
        )

    # schema (§3)
    schema = skin.get("schema")
    if isinstance(schema, bool) or schema != 1:
        res.errors.append(f"Invalid 'schema': {schema!r}. Must be 1.")

    # minApp (§3)
    min_app = skin.get("minApp", 1)
    if isinstance(min_app, bool) or not isinstance(min_app, int) or min_app < 1:
        res.errors.append(f"Invalid 'minApp': {min_app!r}. Must be an integer >= 1.")
        min_app_int = 1
    elif min_app > MAX_SUPPORTED_MIN_APP:
        res.errors.append(
            f"'minApp' is {min_app}, which exceeds supported Level {MAX_SUPPORTED_MIN_APP}."
        )
        min_app_int = min_app
    else:
        min_app_int = min_app
    res.min_app = min_app_int

    # id (§2)
    skin_id = skin.get("id")
    if not isinstance(skin_id, str) or not ID_RE.match(skin_id):
        res.errors.append(
            f"Invalid 'id': {skin_id!r}. Must match ^[A-Za-z0-9_-]{{1,64}}$."
        )
    else:
        res.skin_id = skin_id

    # name & description (§3, §11)
    name = skin.get("name")
    if isinstance(name, dict):
        if not name.get("en") or not name.get("vi"):
            res.warnings.append("Missing 'en' or 'vi' in 'name' (spec §3/§11 recommends both).")
        for lang, val in name.items():
            if isinstance(val, str) and len(val) > 20:
                res.warnings.append(
                    f"'name.{lang}' is {len(val)} chars (spec §3 recommends <= 20 chars)."
                )
    elif isinstance(name, str):
        if len(name) > 20:
            res.warnings.append(f"'name' is {len(name)} chars (spec §3 recommends <= 20 chars).")
        res.warnings.append("'name' should be an object with 'en' and 'vi' keys.")
    else:
        res.warnings.append("Missing 'name' (provide 'en' and 'vi').")

    desc = skin.get("description")
    if isinstance(desc, dict):
        if not desc.get("en") or not desc.get("vi"):
            res.warnings.append("Missing 'en' or 'vi' in 'description'.")
    elif not desc:
        res.warnings.append("Missing 'description' (provide 'en' and 'vi').")

    # preview (§2, §11)
    preview = skin.get("preview")
    if not preview:
        res.warnings.append("Missing 'preview' field (recommended: 'preview.jpg', 480x640).")
    else:
        safe_prev = normalize_safe_path(preview)
        if not safe_prev:
            res.errors.append(f"Unsafe 'preview' path: {preview!r}.")
        elif safe_prev not in files:
            res.warnings.append(f"Preview image '{safe_prev}' not found in package.")

    # imageSets (§6.3)
    image_sets = skin.get("imageSets")
    if isinstance(image_sets, dict):
        for set_name, set_def in image_sets.items():
            if not isinstance(set_def, dict):
                continue
            cnt = set_def.get("count", 0)
            if isinstance(cnt, int) and cnt > 128:
                res.warnings.append(f"imageSets.{set_name}.count={cnt} exceeds 128 limit.")
            pattern = set_def.get("pattern")
            if isinstance(pattern, str) and isinstance(cnt, int) and cnt > 0:
                # Check first frame path safety
                sample_path = pattern.replace("{i:2}", "00").replace("{i}", "0")
                if not normalize_safe_path(sample_path):
                    res.errors.append(f"Unsafe imageSets.{set_name}.pattern: {pattern!r}.")

    # Layers recursive validation (§6, §6.6, §11)
    def validate_layers(layers: Any, depth: int = 0, prefix: str = "") -> None:
        if not isinstance(layers, list):
            return
        for idx, layer in enumerate(layers):
            label = f"{prefix}#{idx}"
            if not isinstance(layer, dict):
                res.warnings.append(f"Layer {label} is not an object and will be skipped.")
                continue
            ltype = layer.get("type")
            if ltype == "frame":
                res.warnings.append(f"Layer {label} uses 'frame' which is not drawn by vBook.")
            elif ltype not in SUPPORTED_LAYER_TYPES:
                res.warnings.append(f"Layer {label} has unsupported type {ltype!r}.")

            if ltype == "image":
                src = layer.get("src")
                if isinstance(src, str) and not has_expr_braces(src):
                    safe_src = normalize_safe_path(src)
                    if not safe_src:
                        res.errors.append(f"Unsafe image path {src!r} in layer {label}.")
                    elif safe_src not in files:
                        res.errors.append(f"Referenced image '{safe_src}' in layer {label} not found.")

            if ltype == "text" and depth == 0 and layer.get("anchor") == "top":
                rect = layer.get("rect")
                if isinstance(rect, dict):
                    top_val = rect.get("top")
                    if isinstance(top_val, (int, float)) and not isinstance(top_val, bool):
                        if top_val < MIN_TOP_TEXT_OFFSET:
                            res.warnings.append(
                                f"Text layer {label} in 'top' anchor has rect.top={top_val} (< 14 dp; may be obscured by status bar)."
                            )

            if ltype == "group":
                next_depth = depth + 1
                if next_depth > MAX_GROUP_DEPTH:
                    res.warnings.append(
                        f"Group layer {label} exceeds max nesting depth of {MAX_GROUP_DEPTH}."
                    )
                rep = layer.get("repeat")
                if isinstance(rep, (int, float)) and not isinstance(rep, bool) and rep > MAX_GROUP_REPEAT:
                    res.warnings.append(
                        f"Group layer {label} has repeat={rep} (exceeds limit of {MAX_GROUP_REPEAT})."
                    )
                children = layer.get("layers")
                if isinstance(children, list):
                    if len(children) > MAX_GROUP_CHILDREN:
                        res.warnings.append(
                            f"Group layer {label} has {len(children)} children (exceeds limit of {MAX_GROUP_CHILDREN})."
                        )
                    if next_depth <= MAX_GROUP_DEPTH:
                        validate_layers(children, next_depth, f"{label} > ")

    validate_layers(skin.get("layers"))

    # Level 2 features vs minApp (§3, §11)
    l2_features = detect_level2_features(skin)
    if l2_features and min_app_int < 2:
        res.warnings.append(
            f"Skin uses Level 2 features ({', '.join(l2_features)}) but minApp is {min_app_int}. Set \"minApp\": 2."
        )

    # WCAG Contrast checks (§5, §9.3)
    base_tokens = dict(DEFAULT_TOKENS)
    if isinstance(skin.get("tokens"), dict):
        for k, v in skin["tokens"].items():
            if isinstance(v, str):
                base_tokens[k] = v

    base_fg = resolve_color(base_tokens.get("text"), base_tokens)
    base_bg = resolve_color(base_tokens.get("background"), base_tokens)
    if base_fg and base_bg:
        cr = contrast_ratio(base_fg, base_bg)
        if cr < MIN_WCAG_CONTRAST:
            res.warnings.append(
                f"Base text/background contrast is {cr:.2f}:1 (minimum 4.5:1 required)."
            )

    # Timeline stops & Oklab midpoints
    timeline = skin.get("timeline")
    parsed_stops: list[tuple[str, int, dict[str, str]]] = []
    if isinstance(timeline, list):
        for s in timeline:
            if isinstance(s, dict):
                at = s.get("at", "")
                mn = parse_time_hhmm(at)
                if mn is not None:
                    toks = {k: v for k, v in (s.get("tokens") or {}).items() if isinstance(v, str)}
                    parsed_stops.append((str(at), mn, toks))
        parsed_stops.sort(key=lambda x: x[1])

    for at, _mn, toks in parsed_stops:
        smap = {**base_tokens, **toks}
        fg = resolve_color(smap.get("text"), smap)
        bg = resolve_color(smap.get("background"), smap)
        if fg and bg:
            cr = contrast_ratio(fg, bg)
            if cr < MIN_WCAG_CONTRAST:
                res.warnings.append(
                    f"Timeline stop {at} has text/background contrast {cr:.2f}:1 (< 4.5:1)."
                )

    if len(parsed_stops) >= 2:
        for i in range(len(parsed_stops)):
            p_at, p_mn, p_toks = parsed_stops[i]
            n_at, n_mn, n_toks = parsed_stops[(i + 1) % len(parsed_stops)]
            span = (n_mn - p_mn) if n_mn > p_mn else (1440 - p_mn + n_mn)
            if span > 15:
                p_map = {**base_tokens, **p_toks}
                n_map = {**base_tokens, **n_toks}
                p_fg = resolve_color(p_map.get("text"), p_map)
                n_fg = resolve_color(n_map.get("text"), n_map)
                p_bg = resolve_color(p_map.get("background"), p_map)
                n_bg = resolve_color(n_map.get("background"), n_map)
                if p_fg and n_fg and p_bg and n_bg:
                    mid_fg = blend_oklab(p_fg, n_fg, 0.5)
                    mid_bg = blend_oklab(p_bg, n_bg, 0.5)
                    cr = contrast_ratio(mid_fg, mid_bg)
                    if cr < MIN_WCAG_CONTRAST:
                        mid_t = format_minute_hhmm(p_mn + span / 2.0)
                        res.warnings.append(
                            f"Timeline blend {p_at}-{n_at} (at {mid_t}) drops text/background contrast to {cr:.2f}:1 (< 4.5:1). Use two stops <= 15 min apart to switch day/night."
                        )

    # Palettes contrast + dark palette presence
    palettes = skin.get("palettes")
    has_dark_palette = False
    if isinstance(palettes, list):
        for idx, p in enumerate(palettes):
            if not isinstance(p, dict):
                continue
            w = p.get("when")
            if isinstance(w, dict) and w.get("dark") is True:
                has_dark_palette = True
            toks = {k: v for k, v in (p.get("tokens") or {}).items() if isinstance(v, str)}
            pmap = {**base_tokens, **toks}
            fg = resolve_color(pmap.get("text"), pmap)
            bg = resolve_color(pmap.get("background"), pmap)
            if fg and bg:
                cr = contrast_ratio(fg, bg)
                if cr < MIN_WCAG_CONTRAST:
                    label = "dark" if (isinstance(w, dict) and w.get("dark") is True) else f"#{idx + 1}"
                    res.warnings.append(
                        f"Palette ({label}) has text/background contrast {cr:.2f}:1 (< 4.5:1)."
                    )

    day_tokens = resolve_tokens(skin, minute=12 * 60, dark=False)
    day_bg = resolve_color(day_tokens.get("background"), day_tokens) or base_bg
    if day_bg and relative_luminance(day_bg) > LIGHT_BG_LUMINANCE and not has_dark_palette:
        res.warnings.append(
            "Light day background detected without a dark palette (when: {\"dark\": true})."
        )

    res.ok = len(res.errors) == 0
    return res


# --- Tier 1 Packager (`pack`) ---

def pack_skin(folder: Path, out_zip: Path) -> int:
    if not folder.is_dir():
        print(f"Error: '{folder}' is not a directory.", file=sys.stderr)
        return 1

    pre = check_skin(folder)
    if not pre.ok:
        print("Cannot pack skin — fix validation errors first:", file=sys.stderr)
        for err in pre.errors:
            print(f"  [ERROR] {err}", file=sys.stderr)
        return 1

    out_zip.parent.mkdir(parents=True, exist_ok=True)
    folder_resolved = folder.resolve()
    total_unpacked = 0
    file_count = 0

    with zipfile.ZipFile(out_zip, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        for root, dirs, filenames in os.walk(folder, followlinks=False):
            dirs[:] = sorted(
                d for d in dirs
                if d not in PACK_EXCLUDE_NAMES and not (Path(root) / d).is_symlink()
            )
            for fn in sorted(filenames):
                if fn in PACK_EXCLUDE_NAMES or fn.endswith(PACK_EXCLUDE_SUFFIXES):
                    continue
                full = Path(root) / fn
                if full.is_symlink():
                    continue
                try:
                    full_resolved = full.resolve()
                    if not full_resolved.is_relative_to(folder_resolved):
                        continue
                except OSError:
                    continue
                if full_resolved == out_zip.resolve():
                    continue
                rel = full.relative_to(folder).as_posix()
                if not is_safe_zip_member(rel):
                    print(f"Skipping unsafe path: {rel}", file=sys.stderr)
                    continue
                total_unpacked += full.stat().st_size
                if total_unpacked > MAX_UNPACKED_BYTES:
                    zf.close()
                    out_zip.unlink(missing_ok=True)
                    print("Error: Unpacked size exceeds 128 MB limit.", file=sys.stderr)
                    return 1
                zf.write(full, arcname=rel)
                file_count += 1

    zip_size = out_zip.stat().st_size
    if zip_size > MAX_ZIP_BYTES:
        out_zip.unlink(missing_ok=True)
        print(f"Error: Packed zip ({zip_size / 1024 / 1024:.1f} MB) exceeds 32 MB limit.", file=sys.stderr)
        return 1

    post = check_skin(out_zip)
    if not post.ok:
        print("Packed zip failed post-check:", file=sys.stderr)
        for err in post.errors:
            print(f"  [ERROR] {err}", file=sys.stderr)
        return 1

    print(f"Packed {file_count} files -> {out_zip} ({zip_size / 1024:.1f} KB)")
    for w in post.warnings:
        print(f"  [WARN] {w}")
    return 0


# --- Tier 2 Renderer (`render` & `preview`) — Lazy Pillow Import ---

SAMPLE_BOOK_NAME = "Những Ký Ức Ở Bến Đò Xưa"
SAMPLE_CHAPTER_TITLE = "Chương VII: Ánh Đèn Khuya Trên Bến Sông Hồng"
SAMPLE_PROSE = [
    "Đêm cuối tháng Chạp, sương muối phủ trắng xóa mặt sông Hồng, làm nhòe đi ánh đèn vàng vọt hắt ra từ những con thuyền neo đậu ven bờ. Gió bấc thổi từng đợt buốt giá qua khe cửa gỗ mục nát, mang theo mùi bùn ngái nồng đặc trưng của vùng bãi bồi mùa nước cạn.",
    "— Ông Tư vẫn chưa nghỉ tay sao? Khuya lắm rồi, sương xuống ướt đẫm cả áo bông kia kìa!",
    "Lão thợ rèn già ngẩng đầu khỏi đống than hồng đang tàn dần, đôi mắt nheo lại sau cặp kính lão trễ xuống sống mũi. Trên mặt bàn gỗ sồi sứt mẻ, chiếc đồng hồ quả lắc bằng đồng thau vừa điểm đúng 02:45 sáng — khoảnh khắc tĩnh lặng nhất trong ngày trước khi phiên chợ sớm bắt đầu nhóm họp.",
    "\"Còn nốt mẻ đinh tán này cho kịp chuyến phà 05:30 sáng mai,\" lão đáp, giọng khàn đặc như tiếng gió lùa qua rặng tre khô. \"Mùa lũ năm nay nước dâng cao hơn năm ngoái gần 1,8 mét; ván thuyền mà không gia cố kỹ thì khó lòng trụ vững trước những đợt sóng ngầm.\"",
    "Bên ngoài hiên nhà, ngọn đèn bão treo lủng lẳng đung đưa theo nhịp gió, hắt những vệt sáng loang lổ lên bức tường vôi đã bong tróc từng mảng lớn. Ở góc sân, cây bàng cổ thụ trơ trụi lá vươn những cành khẳng khiu lên nền trời đen thẫm.",
]


def _import_pillow():
    try:
        from PIL import Image, ImageDraw, ImageFont  # type: ignore
        return Image, ImageDraw, ImageFont
    except ImportError:
        print(
            "Pillow (PIL) is required for 'render' and 'preview' commands.\n"
            "Install it with: pip install Pillow",
            file=sys.stderr,
        )
        sys.exit(2)


def _load_font(ImageFont: Any, family: str | None, size: float, bold: bool = False):
    px = max(8, int(round(size)))
    serif_candidates = [
        "/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf" if bold else "/usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSerif-Bold.ttf" if bold else "/usr/share/fonts/truetype/liberation/LiberationSerif-Regular.ttf",
        "C:/Windows/Fonts/georgiab.ttf" if bold else "C:/Windows/Fonts/georgia.ttf",
        "C:/Windows/Fonts/timesbd.ttf" if bold else "C:/Windows/Fonts/times.ttf",
    ]
    mono_candidates = [
        "/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf" if bold else "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf",
        "C:/Windows/Fonts/consolab.ttf" if bold else "C:/Windows/Fonts/consola.ttf",
    ]
    sans_candidates = [
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf" if bold else "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf" if bold else "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
        "C:/Windows/Fonts/segoeuib.ttf" if bold else "C:/Windows/Fonts/segoeui.ttf",
        "C:/Windows/Fonts/arialbd.ttf" if bold else "C:/Windows/Fonts/arial.ttf",
    ]
    if family == "serif":
        candidates = serif_candidates + sans_candidates
    elif family == "mono":
        candidates = mono_candidates + sans_candidates
    else:
        candidates = sans_candidates + serif_candidates

    for path in candidates:
        if os.path.isfile(path):
            try:
                return ImageFont.truetype(path, px)
            except Exception:
                continue
    return ImageFont.load_default()


def _resolve_rect(
    rect: dict[str, Any] | None,
    box: tuple[float, float, float, float],
    env: dict[str, Any],
) -> tuple[float, float, float, float]:
    bx, by, bw, bh = box
    r = rect if isinstance(rect, dict) else {}

    left = eval_expr_num(r.get("left"), env)
    right = eval_expr_num(r.get("right"), env)
    width = eval_expr_num(r.get("width"), env)

    if left is not None and right is not None:
        x = bx + left
        w = max(0.0, bw - left - right)
    elif left is not None:
        x = bx + left
        w = max(0.0, width) if width is not None else max(0.0, bw - left)
    elif right is not None:
        w = max(0.0, width) if width is not None else max(0.0, bw - right)
        x = bx + bw - right - w
    elif width is not None:
        w = max(0.0, width)
        x = bx + (bw - w) / 2.0
    else:
        x = bx
        w = bw

    top = eval_expr_num(r.get("top"), env)
    bottom = eval_expr_num(r.get("bottom"), env)
    height = eval_expr_num(r.get("height"), env)

    if top is not None and bottom is not None:
        y = by + top
        h = max(0.0, bh - top - bottom)
    elif top is not None:
        y = by + top
        h = max(0.0, height) if height is not None else max(0.0, bh - top)
    elif bottom is not None:
        h = max(0.0, height) if height is not None else max(0.0, bh - bottom)
        y = by + bh - bottom - h
    elif height is not None:
        h = max(0.0, height)
        y = by + (bh - h) / 2.0
    else:
        y = by
        h = bh

    return (x, y, w, h)


def _rgba_tuple(c: RGBA, opacity: float = 1.0) -> tuple[int, int, int, int]:
    return (c.r, c.g, c.b, int(round(clamp(c.a * opacity, 0.0, 1.0) * 255.0)))


def _draw_vertical_gradient(
    Image: Any,
    w: int,
    h: int,
    c1: RGBA,
    c2: RGBA,
    opacity: float,
):
    grad = Image.new("RGBA", (max(1, w), max(1, h)))
    px = grad.load()
    denom = max(1, h - 1)
    for y in range(max(1, h)):
        t = y / denom
        r = int(round(c1.r + (c2.r - c1.r) * t))
        g = int(round(c1.g + (c2.g - c1.g) * t))
        b = int(round(c1.b + (c2.b - c1.b) * t))
        a = int(round(clamp((c1.a + (c2.a - c1.a) * t) * opacity, 0.0, 1.0) * 255.0))
        for x in range(max(1, w)):
            px[x, y] = (r, g, b, a)
    return grad


def _parse_css_gradient_stops(args_str: str, tokens: dict[str, str]) -> list[tuple[RGBA, float]]:
    parts = [p.strip() for p in args_str.split(",") if p.strip()]
    if not parts:
        return []
    # Skip first argument if it's angle/direction/radial descriptor
    first = parts[0].lower()
    start_idx = 0
    if (
        first.startswith("to ")
        or first.endswith(("deg", "turn", "rad", "grad"))
        or "circle" in first
        or "ellipse" in first
        or "at " in first
    ):
        start_idx = 1
    raw_stops = parts[start_idx:][:16]
    parsed: list[tuple[RGBA, float | None]] = []
    for st in raw_stops:
        toks = st.split()
        if not toks:
            continue
        col = resolve_color(toks[0], tokens)
        if col is None:
            continue
        pos: float | None = None
        if len(toks) > 1 and toks[1].endswith("%"):
            try:
                pos = clamp(float(toks[1][:-1]) / 100.0, 0.0, 1.0)
            except ValueError:
                pass
        parsed.append((col, pos))
    if not parsed:
        return []
    n = len(parsed)
    out: list[tuple[RGBA, float]] = []
    for i, (col, pos) in enumerate(parsed):
        if pos is None:
            pos = 0.0 if n == 1 else i / (n - 1)
        out.append((col, pos))
    return out


def _sample_stops(stops: list[tuple[RGBA, float]], t: float) -> RGBA:
    if len(stops) == 1 or t <= stops[0][1]:
        return stops[0][0]
    if t >= stops[-1][1]:
        return stops[-1][0]
    for i in range(len(stops) - 1):
        c1, p1 = stops[i]
        c2, p2 = stops[i + 1]
        if p1 <= t <= p2:
            k = (t - p1) / (p2 - p1) if p2 > p1 else 0.0
            return RGBA(
                int(round(c1.r + (c2.r - c1.r) * k)),
                int(round(c1.g + (c2.g - c1.g) * k)),
                int(round(c1.b + (c2.b - c1.b) * k)),
                c1.a + (c2.a - c1.a) * k,
            )
    return stops[-1][0]


def _render_css_gradient(
    Image: Any,
    w: int,
    h: int,
    grad_str: str,
    tokens: dict[str, str],
    opacity: float,
):
    s = grad_str.strip()
    is_linear = s.lower().startswith("linear-gradient(") and s.endswith(")")
    is_radial = s.lower().startswith("radial-gradient(") and s.endswith(")")
    if not (is_linear or is_radial):
        return None
    inner = s[s.index("(") + 1 : -1]
    stops = _parse_css_gradient_stops(inner, tokens)
    if not stops:
        return None

    # Downscale raster for speed then resize smoothly
    rw, rh = min(max(1, w), 160), min(max(1, h), 160)
    img = Image.new("RGBA", (rw, rh))
    px = img.load()

    if is_linear:
        angle_deg = 180.0
        first = inner.split(",", 1)[0].strip().lower()
        if first.endswith("deg"):
            try:
                angle_deg = float(first[:-3])
            except ValueError:
                pass
        elif first == "to right":
            angle_deg = 90.0
        elif first == "to left":
            angle_deg = 270.0
        elif first == "to top":
            angle_deg = 0.0
        elif first == "to bottom":
            angle_deg = 180.0
        rad = math.radians(angle_deg - 90.0)
        dx, dy = math.cos(rad), math.sin(rad)
        for y in range(rh):
            ny = (y / max(1, rh - 1)) - 0.5
            for x in range(rw):
                nx = (x / max(1, rw - 1)) - 0.5
                t = clamp((nx * dx + ny * dy) + 0.5, 0.0, 1.0)
                c = _sample_stops(stops, t)
                px[x, y] = _rgba_tuple(c, opacity)
    else:
        cx, cy = 0.5, 0.5
        first = inner.split(",", 1)[0].strip().lower()
        m_at = re.search(r"at\s+(\d+(?:\.\d+)?)%\s+(\d+(?:\.\d+)?)%", first)
        if m_at:
            cx = clamp(float(m_at.group(1)) / 100.0, 0.0, 1.0)
            cy = clamp(float(m_at.group(2)) / 100.0, 0.0, 1.0)
        for y in range(rh):
            ny = y / max(1, rh - 1)
            for x in range(rw):
                nx = x / max(1, rw - 1)
                dist = math.hypot(nx - cx, ny - cy) * 1.414
                c = _sample_stops(stops, clamp(dist, 0.0, 1.0))
                px[x, y] = _rgba_tuple(c, opacity)

    if rw != w or rh != h:
        img = img.resize((max(1, w), max(1, h)), Image.Resampling.BILINEAR)
    return img


def _build_env(minute: int, dark: bool, first: bool, page_index: int = 2) -> dict[str, Any]:
    hour = (minute // 60) % 24
    if 5 <= hour < 8:
        phase = "dawn"
    elif 8 <= hour < 17:
        phase = "day"
    elif 17 <= hour < 20:
        phase = "dusk"
    else:
        phase = "night"
    return {
        "book.name": SAMPLE_BOOK_NAME,
        "chapter.title": SAMPLE_CHAPTER_TITLE,
        "chapter.index": 7,
        "chapter.count": 12,
        "page.index": 1 if first else page_index,
        "page.count": 12,
        "chapter.progress": (1 if first else page_index) / 12.0,
        "book.progress": 0.56,
        "chapterSeed": 133742,
        "first": first,
        "dark": dark,
        "time.hour": hour,
        "time.minute": minute % 1440,
        "dayProgress": (minute % 1440) / 1440.0,
        "phase": phase,
        "time.text": format_minute_hhmm(minute),
        "battery": 84,
    }


def _render_single_page(
    folder: Path,
    skin: dict[str, Any],
    width: int,
    height: int,
    minute: int,
    dark: bool,
    first: bool,
    eink: bool = False,
    page_index: int = 2,
):
    Image, ImageDraw, ImageFont = _import_pillow()

    env = _build_env(minute, dark, first, page_index)
    tokens = resolve_tokens(skin, minute, dark, env)
    bg_color = resolve_color(tokens.get("background"), tokens, eink=eink) or RGBA(244, 239, 228, 1.0)
    text_color = resolve_color(tokens.get("text"), tokens, eink=eink) or RGBA(42, 36, 32, 1.0)

    canvas = Image.new("RGBA", (width, height), (bg_color.r, bg_color.g, bg_color.b, 255))

    # Body & anchor boxes (§3, §4)
    body = skin.get("body") if isinstance(skin.get("body"), dict) else {}
    b_top = float(body.get("top", 48))
    b_bottom = float(body.get("bottom", 40))
    b_left = float(body.get("left", 24))
    b_right = float(body.get("right", 24))
    if first and isinstance(body.get("firstTop"), (int, float)):
        max_first_top = max(b_top, (height - b_bottom) * 0.5)
        b_top = min(float(body["firstTop"]), max_first_top)

    anchors = {
        "page": (0.0, 0.0, float(width), float(height)),
        "top": (0.0, 0.0, float(width), max(0.0, b_top)),
        "bottom": (0.0, max(0.0, height - b_bottom), float(width), max(0.0, b_bottom)),
        "body": (
            b_left,
            b_top,
            max(0.0, width - b_left - b_right),
            max(0.0, height - b_top - b_bottom),
        ),
    }

    image_cache: dict[str, Any] = {}
    drawn_counter = [0]

    folder_resolved = folder.resolve()

    def load_img(rel_path: str):
        safe = normalize_safe_path(rel_path)
        if not safe:
            return None
        if safe in image_cache:
            return image_cache[safe]
        full = folder / safe
        if full.is_symlink() or not full.is_file():
            image_cache[safe] = None
            return None
        try:
            if not full.resolve().is_relative_to(folder_resolved):
                image_cache[safe] = None
                return None
            im = Image.open(full).convert("RGBA")
            image_cache[safe] = im
            return im
        except Exception:
            image_cache[safe] = None
            return None

    def paste_image_fit(target_im: Any, src_im: Any, x: int, y: int, w: int, h: int, fit: str, opacity: float):
        if w <= 0 or h <= 0 or src_im is None:
            return
        sw, sh = src_im.size
        if sw <= 0 or sh <= 0:
            return
        if fit == "fill":
            resized = src_im.resize((w, h), Image.Resampling.LANCZOS)
        elif fit == "contain":
            scale = min(w / sw, h / sh)
            nw, nh = max(1, int(round(sw * scale))), max(1, int(round(sh * scale)))
            sub = src_im.resize((nw, nh), Image.Resampling.LANCZOS)
            resized = Image.new("RGBA", (w, h), (0, 0, 0, 0))
            resized.alpha_composite(sub, ((w - nw) // 2, (h - nh) // 2))
        else:  # crop (cover)
            scale = max(w / sw, h / sh)
            nw, nh = max(1, int(round(sw * scale))), max(1, int(round(sh * scale)))
            sub = src_im.resize((nw, nh), Image.Resampling.LANCZOS)
            cx = (nw - w) // 2
            cy = (nh - h) // 2
            resized = sub.crop((cx, cy, cx + w, cy + h))

        if opacity < 0.999:
            alpha = resized.getchannel("A").point(lambda a: int(round(a * opacity)))
            resized.putalpha(alpha)
        target_im.alpha_composite(resized, (x, y))

    def draw_layer(
        target_im: Any,
        layer: dict[str, Any],
        box: tuple[float, float, float, float],
        cur_env: dict[str, Any],
        depth: int = 0,
    ) -> None:
        if drawn_counter[0] >= MAX_TOTAL_DRAWN:
            return
        if not isinstance(layer, dict):
            return
        if not match_when(layer.get("when"), cur_env, minute):
            return
        opacity = eval_expr_num(layer.get("opacity"), cur_env, 1.0)
        if opacity is None or opacity <= 0.0:
            return
        opacity = clamp(opacity, 0.0, 1.0)

        ltype = layer.get("type")
        x, y, w, h = _resolve_rect(layer.get("rect"), box, cur_env)
        ix, iy, iw, ih = int(round(x)), int(round(y)), int(round(w)), int(round(h))

        if ltype == "image":
            if eink:
                return
            src = layer.get("src", "")
            if isinstance(src, str):
                src = eval_template(src, cur_env)
                im = load_img(src)
                if im:
                    paste_image_fit(target_im, im, ix, iy, iw, ih, str(layer.get("fit", "crop")), opacity)
                    drawn_counter[0] += 1

        elif ltype == "texture":
            if eink or iw <= 0 or ih <= 0:
                return
            paper_col = resolve_color(tokens.get("paper") or tokens.get("background"), tokens, eink=False)
            if paper_col:
                overlay = Image.new("RGBA", (iw, ih), _rgba_tuple(paper_col, opacity * 0.35))
                target_im.alpha_composite(overlay, (ix, iy))
                drawn_counter[0] += 1

        elif ltype == "shape":
            if iw <= 0 or ih <= 0:
                return
            kind = layer.get("shape", "rect")
            prog = layer.get("progress")
            draw_w = iw
            if prog is not None:
                if isinstance(prog, (int, float)):
                    p_val = float(prog)
                else:
                    p_str = str(prog).strip()
                    if p_str.startswith("{") and p_str.endswith("}"):
                        p_str = p_str[1:-1]
                    p_val = _to_num(eval_expr(p_str, cur_env))
                draw_w = max(0, int(round(iw * clamp(p_val, 0.0, 1.0))))
                if draw_w <= 0:
                    return

            overlay = Image.new("RGBA", (iw, ih), (0, 0, 0, 0))
            dr = ImageDraw.Draw(overlay)

            fill_str = eval_template(str(layer["fill"]), cur_env) if isinstance(layer.get("fill"), str) else None
            fill_end_str = eval_template(str(layer["fillEnd"]), cur_env) if isinstance(layer.get("fillEnd"), str) else None
            grad_str = eval_template(str(layer["gradient"]), cur_env) if isinstance(layer.get("gradient"), str) else None
            stroke_str = eval_template(str(layer["stroke"]), cur_env) if isinstance(layer.get("stroke"), str) else None

            fill_col = resolve_color(fill_str, tokens, eink=eink) if fill_str else None
            fill_end_col = resolve_color(fill_end_str, tokens, eink=eink) if fill_end_str else None
            stroke_col = resolve_color(stroke_str, tokens, eink=eink) if stroke_str else None
            sw = max(1, int(round(eval_expr_num(layer.get("strokeWidth"), cur_env, 1.0) or 1.0)))
            rad = max(0, int(round(eval_expr_num(layer.get("radius"), cur_env, 0.0) or 0.0)))

            if kind == "line":
                if stroke_col:
                    mid_y = ih // 2
                    dr.line([(0, mid_y), (draw_w, mid_y)], fill=_rgba_tuple(stroke_col, opacity), width=sw)
            elif kind == "circle":
                d_box = [0, 0, max(1, draw_w - 1), max(1, ih - 1)]
                dr.ellipse(
                    d_box,
                    fill=_rgba_tuple(fill_col, opacity) if fill_col else None,
                    outline=_rgba_tuple(stroke_col, opacity) if stroke_col else None,
                    width=sw if stroke_col else 0,
                )
            else:
                if grad_str and not eink:
                    g_im = _render_css_gradient(Image, iw, ih, grad_str, tokens, opacity)
                    if g_im is not None:
                        if draw_w < iw:
                            g_im = g_im.crop((0, 0, draw_w, ih))
                        overlay.alpha_composite(g_im, (0, 0))
                elif fill_col and fill_end_col and not eink:
                    g_im = _draw_vertical_gradient(Image, draw_w, ih, fill_col, fill_end_col, opacity)
                    overlay.alpha_composite(g_im, (0, 0))
                elif fill_col or stroke_col:
                    r_box = [0, 0, max(1, draw_w - 1), max(1, ih - 1)]
                    if rad > 0:
                        dr.rounded_rectangle(
                            r_box,
                            radius=rad,
                            fill=_rgba_tuple(fill_col, opacity) if fill_col else None,
                            outline=_rgba_tuple(stroke_col, opacity) if stroke_col else None,
                            width=sw if stroke_col else 0,
                        )
                    else:
                        dr.rectangle(
                            r_box,
                            fill=_rgba_tuple(fill_col, opacity) if fill_col else None,
                            outline=_rgba_tuple(stroke_col, opacity) if stroke_col else None,
                            width=sw if stroke_col else 0,
                        )

            target_im.alpha_composite(overlay, (ix, iy))
            drawn_counter[0] += 1

        elif ltype == "set":
            if eink or iw <= 0 or ih <= 0:
                return
            set_name = eval_template(str(layer.get("set", "")), cur_env)
            image_sets = skin.get("imageSets") if isinstance(skin.get("imageSets"), dict) else {}
            sdef = image_sets.get(set_name)
            if not isinstance(sdef, dict):
                return
            total = min(128, int(sdef.get("count", 0)))
            pattern = str(sdef.get("pattern", ""))
            if total <= 0 or not pattern:
                return
            count = min(32, max(1, int(eval_expr_num(layer.get("count"), cur_env, 1.0) or 1)))
            gap = float(eval_expr_num(layer.get("gap"), cur_env, 4.0) or 4.0)
            pick_raw = layer.get("pick", 0)
            if isinstance(pick_raw, (int, float)):
                first_idx = int(pick_raw)
            else:
                ps = str(pick_raw).strip()
                if ps.startswith("{") and ps.endswith("}"):
                    ps = ps[1:-1]
                first_idx = int(math.floor(_to_num(eval_expr(ps, cur_env))))
            slot_w = max(1, int(round((iw - gap * (count - 1)) / count)))
            hl = eval_expr_num(layer.get("highlight"), cur_env)
            dim = float(eval_expr_num(layer.get("dim"), cur_env, 0.45) or 0.45)
            for s_idx in range(count):
                idx_mod = (first_idx + s_idx) % total
                img_path = pattern.replace("{i:2}", f"{idx_mod:02d}").replace("{i}", str(idx_mod))
                im = load_img(img_path)
                if im:
                    sx = ix + int(round(s_idx * (slot_w + gap)))
                    s_op = opacity if (hl is None or int(round(hl)) == s_idx) else opacity * dim
                    paste_image_fit(target_im, im, sx, iy, slot_w, ih, "crop", s_op)
                    drawn_counter[0] += 1

        elif ltype == "text":
            if iw <= 0 or ih <= 0:
                return
            raw_val = str(layer.get("value", ""))
            text_out = eval_template(raw_val, cur_env)
            if not text_out:
                return
            size = clamp(eval_expr_num(layer.get("size"), cur_env, 12.0) or 12.0, 4.0, 96.0)
            weight = eval_expr_num(layer.get("weight"), cur_env, 400.0) or 400.0
            col_str = eval_template(str(layer.get("color", "text")), cur_env)
            col = resolve_color(col_str, tokens, eink=eink) or text_color
            font = _load_font(ImageFont, layer.get("font"), size, bold=(weight >= 600))
            align = str(layer.get("align", "start"))

            overlay = Image.new("RGBA", (iw, ih), (0, 0, 0, 0))
            dr = ImageDraw.Draw(overlay)
            bbox = dr.textbbox((0, 0), text_out, font=font)
            tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
            if align == "center":
                tx = max(0, (iw - tw) // 2)
            elif align == "end":
                tx = max(0, iw - tw)
            else:
                tx = 0
            ty = max(0, (ih - th) // 2 - bbox[1])
            dr.text((tx, ty), text_out, font=font, fill=_rgba_tuple(col, opacity))
            target_im.alpha_composite(overlay, (ix, iy))
            drawn_counter[0] += 1

        elif ltype == "group" and depth < MAX_GROUP_DEPTH:
            children = layer.get("layers")
            if not isinstance(children, list) or iw <= 0 or ih <= 0:
                return
            rep = int(clamp(eval_expr_num(layer.get("repeat"), cur_env, 1.0) or 1.0, 1.0, MAX_GROUP_REPEAT))
            child_list = children[:MAX_GROUP_CHILDREN]
            grp_drawn = 0
            for gi in range(rep):
                if grp_drawn >= MAX_GROUP_DRAWN:
                    break
                sub_env = {**cur_env, "i": gi, "n": rep}
                grp_canvas = Image.new("RGBA", (iw, ih), (0, 0, 0, 0))
                for ch in child_list:
                    if grp_drawn >= MAX_GROUP_DRAWN:
                        break
                    before = drawn_counter[0]
                    draw_layer(grp_canvas, ch, (0.0, 0.0, float(iw), float(ih)), sub_env, depth + 1)
                    grp_drawn += drawn_counter[0] - before
                rot = float(eval_expr_num(layer.get("rotate"), sub_env, 0.0) or 0.0)
                sc = float(eval_expr_num(layer.get("scale"), sub_env, 1.0) or 1.0)
                tx = float(eval_expr_num(layer.get("translateX"), sub_env, 0.0) or 0.0)
                ty = float(eval_expr_num(layer.get("translateY"), sub_env, 0.0) or 0.0)
                if sc != 1.0 and sc > 0.05:
                    nw, nh = max(1, int(round(iw * sc))), max(1, int(round(ih * sc)))
                    grp_canvas = grp_canvas.resize((nw, nh), Image.Resampling.BILINEAR)
                if abs(rot) > 0.01:
                    grp_canvas = grp_canvas.rotate(-rot, expand=True, resample=Image.Resampling.BICUBIC)
                px = ix + int(round((iw - grp_canvas.width) / 2.0 + tx))
                py = iy + int(round((ih - grp_canvas.height) / 2.0 + ty))
                target_im.alpha_composite(grp_canvas, (px, py))

    # Split layers into under-text (z < 0) and over-text (z >= 0) (§6)
    layers = skin.get("layers") if isinstance(skin.get("layers"), list) else []
    under: list[dict[str, Any]] = []
    over: list[dict[str, Any]] = []
    for l in layers:
        if not isinstance(l, dict):
            continue
        ltype = l.get("type")
        default_z = 1 if ltype in ("set", "text") else -1
        z = l.get("z", default_z)
        if isinstance(z, (int, float)) and z < 0:
            under.append(l)
        else:
            over.append(l)

    def get_anchor_box(l: dict[str, Any]) -> tuple[float, float, float, float]:
        default_anchor = "body" if l.get("type") == "texture" else "page"
        return anchors.get(str(l.get("anchor", default_anchor)), anchors["page"])

    for l in under:
        draw_layer(canvas, l, get_anchor_box(l), env, 0)

    # Draw realistic Vietnamese body text inside `body` box
    bx, by, bw, bh = anchors["body"]
    if bw > 40 and bh > 40:
        body_font = _load_font(ImageFont, "serif", 16.5, bold=False)
        dr = ImageDraw.Draw(canvas)
        line_h = 26
        cur_y = int(round(by + 4))
        max_y = int(round(by + bh - line_h))
        fill_rgba = _rgba_tuple(text_color, 1.0)
        for para in SAMPLE_PROSE:
            if cur_y > max_y:
                break
            words = para.split(" ")
            line = ""
            for w in words:
                cand = f"{line} {w}".strip()
                if dr.textlength(cand, font=body_font) <= bw:
                    line = cand
                else:
                    if line:
                        dr.text((int(round(bx)), cur_y), line, font=body_font, fill=fill_rgba)
                        cur_y += line_h
                        if cur_y > max_y:
                            break
                    line = w
            if line and cur_y <= max_y:
                dr.text((int(round(bx)), cur_y), line, font=body_font, fill=fill_rgba)
                cur_y += line_h + 10

    for l in over:
        draw_layer(canvas, l, get_anchor_box(l), env, 0)

    return canvas.convert("RGB")


def render_skin_previews(folder: Path, out_dir: Path) -> int:
    Image, _, _ = _import_pillow()
    if not folder.is_dir():
        print(f"[ERROR] '{folder}' is not a directory. Pass an unpacked skin folder to 'render'.", file=sys.stderr)
        return 1
    skin, _, _, _, errs = _load_source(folder)
    if skin is None or not isinstance(skin, dict):
        for e in errs:
            print(f"[ERROR] {e}", file=sys.stderr)
        return 1

    out_dir.mkdir(parents=True, exist_ok=True)
    renders: list[tuple[str, Any]] = [
        ("portrait_day.png", _render_single_page(folder, skin, 393, 852, 10 * 60, False, False, False, 2)),
        ("portrait_night.png", _render_single_page(folder, skin, 393, 852, 22 * 60, True, False, False, 2)),
        ("portrait_first.png", _render_single_page(folder, skin, 393, 852, 10 * 60, False, True, False, 1)),
        ("portrait_dusk.png", _render_single_page(folder, skin, 393, 852, 18 * 60 + 30, False, False, False, 5)),
        ("eink.png", _render_single_page(folder, skin, 393, 852, 10 * 60, False, False, True, 2)),
    ]

    # 2-page spread 1280x800
    left_p = _render_single_page(folder, skin, 640, 800, 10 * 60, False, False, False, 2)
    right_p = _render_single_page(folder, skin, 640, 800, 10 * 60, False, False, False, 3)
    spread = Image.new("RGB", (1280, 800))
    spread.paste(left_p, (0, 0))
    spread.paste(right_p, (640, 0))
    renders.append(("spread_2page.png", spread))

    for filename, img in renders:
        dest = out_dir / filename
        img.save(dest, format="PNG")
        print(f"Rendered {dest}")
    return 0


def generate_preview_jpg(folder: Path, out_path: Path | None) -> int:
    _import_pillow()
    if not folder.is_dir():
        print(f"[ERROR] '{folder}' is not a directory. Pass an unpacked skin folder to 'preview'.", file=sys.stderr)
        return 1
    skin, _, _, _, errs = _load_source(folder)
    if skin is None or not isinstance(skin, dict):
        for e in errs:
            print(f"[ERROR] {e}", file=sys.stderr)
        return 1

    dest = out_path if out_path is not None else (folder / "preview.jpg")
    dest.parent.mkdir(parents=True, exist_ok=True)
    img = _render_single_page(folder, skin, 480, 640, 10 * 60, False, False, False, 2)
    img.save(dest, format="JPEG", quality=88, optimize=True)
    print(f"Saved preview {dest} (480x640, {dest.stat().st_size / 1024:.1f} KB)")
    return 0


# --- CLI Entrypoint ---

def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="vbook_skin_check.py",
        description="vBook Reader Skin Validator, Renderer & Packager (Level 2).",
    )
    sub = parser.add_subparsers(dest="command", required=True)

    p_check = sub.add_parser("check", help="Validate a skin folder or .zip package.")
    p_check.add_argument("target", type=Path, help="Path to skin folder or .zip file.")
    p_check.add_argument("--json", action="store_true", help="Output machine-readable JSON.")

    p_render = sub.add_parser("render", help="Render PNG previews (requires Pillow).")
    p_render.add_argument("folder", type=Path, help="Path to skin folder.")
    p_render.add_argument("--out", type=Path, required=True, help="Output directory for PNGs.")

    p_prev = sub.add_parser("preview", help="Generate 480x640 preview.jpg (requires Pillow).")
    p_prev.add_argument("folder", type=Path, help="Path to skin folder.")
    p_prev.add_argument("--out", type=Path, default=None, help="Output JPEG path (default: <folder>/preview.jpg).")

    p_pack = sub.add_parser("pack", help="Validate and pack a skin folder into a clean .zip.")
    p_pack.add_argument("folder", type=Path, help="Path to skin folder.")
    p_pack.add_argument("out_zip", type=Path, help="Destination .zip file path.")

    args = parser.parse_args(argv)

    if args.command == "check":
        res = check_skin(args.target)
        if args.json:
            print(json.dumps(res.to_dict(), ensure_ascii=False, indent=2))
        else:
            status = "PASS" if res.ok else "FAIL"
            print(f"[{status}] id={res.skin_id or '?'} minApp={res.min_app or '?'} files={res.file_count}")
            for err in res.errors:
                print(f"  [ERROR] {err}")
            for warn in res.warnings:
                print(f"  [WARN]  {warn}")
        return 0 if res.ok else 1

    if args.command == "pack":
        return pack_skin(args.folder, args.out_zip)

    if args.command == "render":
        return render_skin_previews(args.folder, args.out)

    if args.command == "preview":
        return generate_preview_jpg(args.folder, args.out)

    return 1


if __name__ == "__main__":
    sys.exit(main())
