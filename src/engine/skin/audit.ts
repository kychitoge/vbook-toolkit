import {
  DEFAULT_TOKENS,
  RGBA,
  blendOklab,
  relativeLuminance,
  resolveColor,
  resolveTokens,
} from './color';
import { BaseLayer, GroupLayer, SkinJson, SkinLayer, TextLayer } from './types';
import { parseTimeHHMM } from './when';

export const MIN_WCAG_CONTRAST = 4.5;
const LIGHT_BG_LUMINANCE_THRESHOLD = 0.4;
const MIN_TOP_TEXT_OFFSET_DP = 14;

const DYNAMIC_NUM_FIELDS = [
  'opacity',
  'size',
  'weight',
  'letterSpacing',
  'maxLines',
  'strokeWidth',
  'radius',
  'gap',
  'dim',
  'highlight',
  'count',
  'rotate',
  'scale',
  'translateX',
  'translateY',
  'repeat',
] as const;

const DYNAMIC_RECT_FIELDS = ['left', 'right', 'top', 'bottom', 'width', 'height'] as const;
const DYNAMIC_STRING_FIELDS = ['color', 'fill', 'fillEnd', 'stroke', 'src', 'set', 'gradient'] as const;

function hasExprBraces(val: unknown): val is string {
  return typeof val === 'string' && val.includes('{') && val.includes('}');
}

function formatMinuteHHMM(minute: number): string {
  const m = ((Math.round(minute) % 1440) + 1440) % 1440;
  const hh = String(Math.floor(m / 60)).padStart(2, '0');
  const mm = String(m % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

function compositeOver(fg: RGBA, bg: RGBA): RGBA {
  if (fg.a >= 0.999) return fg;
  const a = fg.a;
  return {
    r: Math.round(fg.r * a + bg.r * (1 - a)),
    g: Math.round(fg.g * a + bg.g * (1 - a)),
    b: Math.round(fg.b * a + bg.b * (1 - a)),
    a: 1,
  };
}

/**
 * Compute WCAG 2.1 contrast ratio between two colours: (L1 + 0.05) / (L2 + 0.05).
 * If `c1` is semi-transparent and `c2` is opaque, `c1` is alpha-composited over `c2`.
 */
export function contrastRatio(c1: RGBA, c2: RGBA): number {
  const effectiveC1 = c1.a < 0.999 && c2.a >= 0.999 ? compositeOver(c1, c2) : c1;
  const l1 = relativeLuminance(effectiveC1);
  const l2 = relativeLuminance(c2);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function scanExprTextForL2Vars(raw: string, features: Set<string>): void {
  if (/\btime\.text\b/.test(raw)) {
    features.add('time.text');
  }
  if (/\bbattery\b/.test(raw)) {
    features.add('battery');
  }
}

function scanTemplateForL2Vars(raw: string, features: Set<string>): void {
  const re = /\{([^}]*)\}/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(raw)) !== null) {
    scanExprTextForL2Vars(match[1], features);
  }
}

function scanLayersForL2(
  layers: Array<SkinLayer | (BaseLayer & Record<string, unknown>)> | undefined,
  features: Set<string>,
  depth = 0
): void {
  if (!Array.isArray(layers) || depth > 8) return;

  for (const rawLayer of layers) {
    if (!rawLayer || typeof rawLayer !== 'object') continue;
    const layer = rawLayer as Record<string, unknown>;

    if (layer.type === 'group') {
      features.add('group');
    }

    const when = layer.when as Record<string, unknown> | undefined;
    if (when && typeof when === 'object' && typeof when.if === 'string' && when.if.trim() !== '') {
      features.add('when.if');
      scanExprTextForL2Vars(when.if, features);
    }

    // Check §7.1 numeric fields written as `{...}` expressions
    for (const field of DYNAMIC_NUM_FIELDS) {
      if (hasExprBraces(layer[field])) {
        features.add('biểu thức làm giá trị (§7.1)');
        scanExprTextForL2Vars(layer[field] as string, features);
      }
    }

    // Check §7.1 rect fields written as `{...}` expressions
    const rect = layer.rect as Record<string, unknown> | undefined;
    if (rect && typeof rect === 'object') {
      for (const side of DYNAMIC_RECT_FIELDS) {
        if (hasExprBraces(rect[side])) {
          features.add('biểu thức làm giá trị (§7.1)');
          scanExprTextForL2Vars(rect[side] as string, features);
        }
      }
    }

    // Check §7.1 colour / src / set / gradient fields containing `{...}`
    for (const field of DYNAMIC_STRING_FIELDS) {
      if (hasExprBraces(layer[field])) {
        features.add('biểu thức làm giá trị (§7.1)');
        scanTemplateForL2Vars(layer[field] as string, features);
      }
    }

    // Scan Level 1 template/expression fields for Level 2 variables (`time.text`, `battery`)
    if (typeof layer.value === 'string') {
      scanTemplateForL2Vars(layer.value, features);
    }
    for (const exprField of ['pick', 'progress'] as const) {
      if (typeof layer[exprField] === 'string') {
        scanExprTextForL2Vars(layer[exprField] as string, features);
      }
    }

    if (layer.type === 'group') {
      const grp = layer as unknown as GroupLayer;
      scanLayersForL2(grp.layers, features, depth + 1);
    }
  }
}

/**
 * Detect Level 2 (`minApp: 2`) features used in a skin (§3, §6.6, §7, §7.1).
 */
export function usesLevel2Features(skin: SkinJson): string[] {
  const features = new Set<string>();

  if (skin.body && typeof skin.body.firstTop === 'number') {
    features.add('body.firstTop');
  }

  if (Array.isArray(skin.palettes)) {
    for (const p of skin.palettes) {
      if (p?.when && typeof p.when.if === 'string' && p.when.if.trim() !== '') {
        features.add('when.if');
        scanExprTextForL2Vars(p.when.if, features);
      }
    }
  }

  scanLayersForL2(skin.layers, features);

  return Array.from(features);
}

export interface AuditSkinOptions {
  hasPreviewAsset?: boolean;
  isZip?: boolean;
}

/**
 * Audit a validated vBook skin against WCAG legibility & spec §11 checklist.
 * Returns concise, blame-free Vietnamese warnings.
 */
export function auditSkin(skin: SkinJson, opts: AuditSkinOptions = {}): string[] {
  const warnings: string[] = [];

  const baseTokens: Record<string, string> = {
    ...DEFAULT_TOKENS,
    ...(skin.tokens ?? {}),
  };

  // 1a. Base token contrast check
  const baseText = resolveColor(baseTokens.text, baseTokens);
  const baseBg = resolveColor(baseTokens.background, baseTokens);
  if (baseText && baseBg) {
    const ratio = contrastRatio(baseText, baseBg);
    if (ratio < MIN_WCAG_CONTRAST) {
      warnings.push(
        `Độ tương phản giữa chữ (text) và nền (background) mặc định là ${ratio.toFixed(2)}:1, thấp hơn mức khuyến nghị 4.5:1. Điều chỉnh màu để chữ dễ đọc hơn.`
      );
    }
  }

  // 1b. Timeline stops & midpoints (> 15 min span) contrast check
  const timeline = skin.timeline ?? [];
  const parsedStops = timeline
    .map((s) => ({ at: s.at, minute: parseTimeHHMM(s.at), tokens: s.tokens ?? {} }))
    .filter(
      (s): s is { at: string; minute: number; tokens: Record<string, string> } =>
        s.minute !== null
    )
    .sort((a, b) => a.minute - b.minute);

  for (const stop of parsedStops) {
    const stopMap = { ...baseTokens, ...stop.tokens };
    const fg = resolveColor(stopMap.text, stopMap);
    const bg = resolveColor(stopMap.background, stopMap);
    if (fg && bg) {
      const ratio = contrastRatio(fg, bg);
      if (ratio < MIN_WCAG_CONTRAST) {
        warnings.push(
          `Mốc thời gian ${stop.at} có độ tương phản chữ/nền là ${ratio.toFixed(2)}:1 (cần tối thiểu 4.5:1).`
        );
      }
    }
  }

  if (parsedStops.length >= 2) {
    for (let i = 0; i < parsedStops.length; i++) {
      const prev = parsedStops[i];
      const next = parsedStops[(i + 1) % parsedStops.length];
      const span =
        next.minute > prev.minute
          ? next.minute - prev.minute
          : 1440 - prev.minute + next.minute;

      if (span > 15) {
        const prevMap = { ...baseTokens, ...prev.tokens };
        const nextMap = { ...baseTokens, ...next.tokens };
        const prevFg = resolveColor(prevMap.text, prevMap);
        const nextFg = resolveColor(nextMap.text, nextMap);
        const prevBg = resolveColor(prevMap.background, prevMap);
        const nextBg = resolveColor(nextMap.background, nextMap);

        if (prevFg && nextFg && prevBg && nextBg) {
          const midFg = blendOklab(prevFg, nextFg, 0.5);
          const midBg = blendOklab(prevBg, nextBg, 0.5);
          const ratio = contrastRatio(midFg, midBg);
          if (ratio < MIN_WCAG_CONTRAST) {
            const midTime = formatMinuteHHMM(prev.minute + span / 2);
            warnings.push(
              `Khoảng chuyển màu ${prev.at}–${next.at} (lúc ${midTime}) bị giảm tương phản còn ${ratio.toFixed(2)}:1 do pha màu chữ/nền. Đặt 2 mốc cách nhau tối đa 15 phút để chuyển hẳn ngày/đêm.`
            );
          }
        }
      }
    }
  }

  // 1c. Palettes contrast check
  const palettes = skin.palettes ?? [];
  palettes.forEach((p, idx) => {
    const pMap = { ...baseTokens, ...(p.tokens ?? {}) };
    const fg = resolveColor(pMap.text, pMap);
    const bg = resolveColor(pMap.background, pMap);
    if (fg && bg) {
      const ratio = contrastRatio(fg, bg);
      if (ratio < MIN_WCAG_CONTRAST) {
        const label = p.when?.dark === true ? 'chế độ tối (dark)' : `palette #${idx + 1}`;
        warnings.push(
          `Bảng màu ${label} có độ tương phản chữ/nền là ${ratio.toFixed(2)}:1 (cần tối thiểu 4.5:1).`
        );
      }
    }
  });

  // 2. Light day background without dark palette
  const dayTokens = resolveTokens(skin, { minute: 12 * 60, dark: false });
  const dayBg = resolveColor(dayTokens.background, dayTokens) ?? baseBg;
  const hasDarkPalette = palettes.some((p) => p?.when?.dark === true);
  if (dayBg && relativeLuminance(dayBg) > LIGHT_BG_LUMINANCE_THRESHOLD && !hasDarkPalette) {
    warnings.push(
      'Skin dùng nền sáng ban ngày nhưng chưa có bảng màu chế độ tối ("when": {"dark": true}). Nên bổ sung để dễ đọc vào ban đêm.'
    );
  }

  // 3. Text layer in `top` anchor with numeric `rect.top < 14`
  const topLayers = skin.layers ?? [];
  const lowTopTextCount = topLayers.filter((l) => {
    if (!l || l.type !== 'text') return false;
    const textLayer = l as TextLayer;
    if (textLayer.anchor !== 'top') return false;
    const topVal = textLayer.rect?.top;
    return typeof topVal === 'number' && topVal < MIN_TOP_TEXT_OFFSET_DP;
  }).length;

  if (lowTopTextCount > 0) {
    warnings.push(
      `Có ${lowTopTextCount} lớp chữ ở vùng đầu trang (anchor "top") đặt rect.top < 14 dp, dễ bị thanh trạng thái che. Nên đặt rect.top từ 14 dp trở lên.`
    );
  }

  // 4. Level 2 features used while minApp < 2
  const l2Features = usesLevel2Features(skin);
  const minApp = skin.minApp ?? 1;
  if (l2Features.length > 0 && minApp < 2) {
    warnings.push(
      `Skin dùng tính năng Level 2 (${l2Features.join(', ')}) nhưng "minApp" đang là ${minApp}. Đặt "minApp": 2 để ứng dụng cũ không hiển thị lỗi.`
    );
  }

  // 5. Missing preview asset in zip package
  if (opts.isZip && !opts.hasPreviewAsset) {
    warnings.push(
      'Gói .zip chưa có ảnh xem trước (preview.jpg, kích thước 480×640). Nên bổ sung để hiển thị đẹp trong danh sách skin.'
    );
  }

  return warnings;
}
