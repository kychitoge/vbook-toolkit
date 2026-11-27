import React, { useLayoutEffect, useRef } from 'react';
import {
  ExprContext,
  ImageLayer,
  SetLayer,
  ShapeLayer,
  SkinLayer,
  SkinPackage,
  TextLayer,
  TextureLayer,
  TextureName,
} from '../../engine/skin/types';
import { getAnchorBoxes, resolveRect } from '../../engine/skin/geometry';
import { resolveColor, rgbaToCss } from '../../engine/skin/color';
import { matchWhen } from '../../engine/skin/when';
import { evaluateNumber, renderTemplate } from '../../engine/skin/expression';
import { normalizeSafePath } from '../../engine/skin/loader';
import { getTextureTileUrl, isLightPaper } from '../../engine/skin/textures';

export interface SkinPageProps {
  pkg: SkinPackage;
  width: number;
  height: number;
  tokens: Record<string, string>;
  ctx: ExprContext;
  eink: boolean;
  showStatusBar: boolean;
  readerFontFamily: string;
  paragraphs: string[];
  /** 0-based page index inside the current chapter for column translation */
  columnPageIndex: number;
  onPageCountMeasured?: (count: number) => void;
}

const VALID_TEXTURES = new Set<TextureName>(['paper', 'do', 'linen', 'aged']);

function getDefaultZ(type: string): number {
  return type === 'set' || type === 'text' ? 1 : -1;
}

export const READER_FONT_MAP: Record<'serif' | 'sans' | 'mono', string> = {
  serif: '"Noto Serif", "Times New Roman", serif',
  sans: 'Inter, "Segoe UI", system-ui, sans-serif',
  mono: '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
};

function resolveFontCss(font: TextLayer['font'], readerFontFamily: string): string {
  if (font && font in READER_FONT_MAP) return READER_FONT_MAP[font];
  return readerFontFamily;
}

function formatSetPattern(pattern: string, index: number): string {
  return pattern.replace(/\{i(?::(\d+))?\}/g, (_, padWidth) => {
    const w = padWidth ? Number(padWidth) : 0;
    return w > 0 ? String(index).padStart(w, '0') : String(index);
  });
}

export const SkinPage: React.FC<SkinPageProps> = ({
  pkg,
  width,
  height,
  tokens,
  ctx,
  eink,
  showStatusBar,
  readerFontFamily,
  paragraphs,
  columnPageIndex,
  onPageCountMeasured,
}) => {
  const colRef = useRef<HTMLDivElement>(null);
  const anchors = getAnchorBoxes(width, height, pkg.skin.body);
  const bodyBox = anchors.body;
  const colW = Math.max(40, bodyBox.width);

  useLayoutEffect(() => {
    const el = colRef.current;
    if (!el || bodyBox.width <= 0 || !onPageCountMeasured) return;

    const measure = () => {
      const count = Math.max(1, Math.round(el.scrollWidth / colW));
      onPageCountMeasured(count);
    };
    measure();

    let cancelled = false;
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      document.fonts.ready.then(() => {
        if (!cancelled) measure();
      });
    }
    return () => {
      cancelled = true;
    };
  }, [width, height, bodyBox.width, bodyBox.height, colW, paragraphs, readerFontFamily, onPageCountMeasured]);

  const bgCss = rgbaToCss(resolveColor('background', tokens, 0, eink), '#f4efe4');
  const textCss = rgbaToCss(resolveColor('text', tokens, 0, eink), '#2a2420');
  const accentCss = rgbaToCss(resolveColor('accent', tokens, 0, eink), '#a0522d');

  // Filter & partition layers
  const rawLayers = pkg.skin.layers ?? [];
  const visibleLayers: Array<{ layer: SkinLayer; z: number; idx: number }> = [];

  rawLayers.forEach((raw, idx) => {
    if (!raw || typeof raw !== 'object') return;
    const type = raw.type;
    if (
      type !== 'image' &&
      type !== 'shape' &&
      type !== 'set' &&
      type !== 'text' &&
      type !== 'texture'
    ) {
      return;
    }
    if (eink && (type === 'image' || type === 'set' || type === 'texture')) {
      return;
    }
    const opacity = typeof raw.opacity === 'number' ? raw.opacity : 1;
    if (opacity <= 0) return;

    if (
      !matchWhen(raw.when, {
        first: ctx.first,
        dark: ctx.dark,
        minute: ctx.timeMinute,
      })
    ) {
      return;
    }

    const z = typeof raw.z === 'number' && Number.isFinite(raw.z) ? raw.z : getDefaultZ(type);
    visibleLayers.push({ layer: raw as SkinLayer, z, idx });
  });

  const underLayers = visibleLayers
    .filter((l) => l.z < 0)
    .sort((a, b) => a.z - b.z || a.idx - b.idx);
  const overLayers = visibleLayers
    .filter((l) => l.z >= 0)
    .sort((a, b) => a.z - b.z || a.idx - b.idx);

  const renderLayer = (item: { layer: SkinLayer; idx: number }) => {
    const { layer, idx } = item;
    const defaultAnchor = layer.type === 'texture' ? 'body' : 'page';
    const anchorKey = layer.anchor ?? defaultAnchor;
    const anchorBox = anchors[anchorKey] ?? anchors.page;
    const rect = resolveRect(anchorBox, layer.rect);
    const opacity = typeof layer.opacity === 'number' ? Math.max(0, Math.min(1, layer.opacity)) : 1;

    const baseStyle: React.CSSProperties = {
      position: 'absolute',
      left: `${rect.x}px`,
      top: `${rect.y}px`,
      width: `${rect.width}px`,
      height: `${rect.height}px`,
      opacity,
      pointerEvents: 'none',
    };

    if (layer.type === 'image') {
      const imgLayer = layer as ImageLayer;
      const safePath = normalizeSafePath(imgLayer.src);
      const url = safePath ? pkg.assets.get(safePath) : undefined;
      if (!url) return null;
      const fit = imgLayer.fit ?? 'crop';
      const objectFit = fit === 'contain' ? 'contain' : fit === 'fill' ? 'fill' : 'cover';
      return (
        <img
          key={idx}
          src={url}
          alt=""
          draggable={false}
          style={{ ...baseStyle, objectFit }}
        />
      );
    }

    if (layer.type === 'texture') {
      const texLayer = layer as TextureLayer;
      const texName: TextureName =
        texLayer.texture && VALID_TEXTURES.has(texLayer.texture) ? texLayer.texture : 'paper';
      const paperRgba =
        resolveColor('paper', tokens, 0, eink) ??
        resolveColor('background', tokens, 0, eink) ?? { r: 244, g: 239, b: 228, a: 1 };
      const paperCss = rgbaToCss({ ...paperRgba, a: 1 });
      const tileUrl = getTextureTileUrl(texName, isLightPaper(paperRgba));
      const radius = typeof texLayer.radius === 'number' ? texLayer.radius : 0;

      // Note: base paper is 100% opaque; `opacity` applies only to the grain overlay (§6.5 & texture spec)
      return (
        <div
          key={idx}
          style={{
            position: 'absolute',
            left: `${rect.x}px`,
            top: `${rect.y}px`,
            width: `${rect.width}px`,
            height: `${rect.height}px`,
            borderRadius: radius > 0 ? `${radius}px` : undefined,
            overflow: 'hidden',
            backgroundColor: paperCss,
            pointerEvents: 'none',
          }}
        >
          {tileUrl && (
            <div
              style={{
                position: 'absolute',
                inset: 0,
                opacity,
                backgroundImage: `url(${tileUrl})`,
                backgroundSize: '180px 180px',
                backgroundRepeat: 'repeat',
              }}
            />
          )}
        </div>
      );
    }

    if (layer.type === 'shape') {
      const shapeLayer = layer as ShapeLayer;
      const kind = shapeLayer.shape ?? 'rect';
      const strokeW = typeof shapeLayer.strokeWidth === 'number' ? shapeLayer.strokeWidth : 1;
      const strokeCss = shapeLayer.stroke
        ? rgbaToCss(resolveColor(shapeLayer.stroke, tokens, 0, eink))
        : undefined;
      const fillCss = shapeLayer.fill
        ? rgbaToCss(resolveColor(shapeLayer.fill, tokens, 0, eink))
        : undefined;
      const fillEndCss = shapeLayer.fillEnd
        ? rgbaToCss(resolveColor(shapeLayer.fillEnd, tokens, 0, eink))
        : undefined;
      const bgStyle =
        fillCss && fillEndCss
          ? `linear-gradient(to bottom, ${fillCss}, ${fillEndCss})`
          : fillCss;

      if (kind === 'line') {
        if (!strokeCss) return null;
        return (
          <div
            key={idx}
            style={{
              ...baseStyle,
              top: `${rect.y + rect.height / 2 - strokeW / 2}px`,
              height: `${strokeW}px`,
              backgroundColor: strokeCss,
            }}
          />
        );
      }

      const progressRatio =
        shapeLayer.progress !== undefined
          ? Math.max(0, Math.min(1, evaluateNumber(shapeLayer.progress, ctx, 0)))
          : 1;

      if (kind === 'circle') {
        const size = Math.min(rect.width, rect.height);
        return (
          <div
            key={idx}
            style={{
              ...baseStyle,
              left: `${rect.x + (rect.width - size) / 2}px`,
              top: `${rect.y + (rect.height - size) / 2}px`,
              width: `${size}px`,
              height: `${size}px`,
              borderRadius: '9999px',
              background: bgStyle,
              border: strokeCss ? `${strokeW}px solid ${strokeCss}` : undefined,
              boxSizing: 'border-box',
            }}
          />
        );
      }

      const radius = typeof shapeLayer.radius === 'number' ? shapeLayer.radius : 0;
      const drawnWidth = rect.width * progressRatio;
      if (shapeLayer.progress !== undefined && drawnWidth <= 0) {
        return null;
      }
      return (
        <div
          key={idx}
          style={{
            ...baseStyle,
            width: `${drawnWidth}px`,
            borderRadius: radius > 0 ? `${radius}px` : undefined,
            background: bgStyle,
            border: strokeCss ? `${strokeW}px solid ${strokeCss}` : undefined,
            boxSizing: 'border-box',
          }}
        />
      );
    }

    if (layer.type === 'set') {
      const setLayer = layer as SetLayer;
      const setDef = setLayer.set ? pkg.skin.imageSets?.[setLayer.set] : undefined;
      if (!setDef || !setDef.pattern || !setDef.count || setDef.count < 1) return null;

      const setCount = Math.min(128, Math.floor(setDef.count));
      const rowCount = Math.max(1, Math.min(32, Math.floor(setLayer.count ?? 1)));
      const gap = typeof setLayer.gap === 'number' ? setLayer.gap : 4;
      const radius = typeof setLayer.radius === 'number' ? setLayer.radius : 2;
      const dim = typeof setLayer.dim === 'number' ? setLayer.dim : 0.45;
      const pickStart = Math.trunc(evaluateNumber(setLayer.pick, ctx, 0));
      const slotW = Math.max(0, (rect.width - gap * (rowCount - 1)) / rowCount);
      const hasHighlight = setLayer.highlight !== null && setLayer.highlight !== undefined;

      return (
        <div
          key={idx}
          style={{
            ...baseStyle,
            display: 'flex',
            alignItems: 'stretch',
            gap: `${gap}px`,
          }}
        >
          {Array.from({ length: rowCount }, (_, slotIdx) => {
            const imgIndex = (((pickStart + slotIdx) % setCount) + setCount) % setCount;
            const relPath = normalizeSafePath(formatSetPattern(setDef.pattern, imgIndex));
            const url = relPath ? pkg.assets.get(relPath) : undefined;
            const isHighlighted = hasHighlight && setLayer.highlight === slotIdx;
            const slotOpacity = !hasHighlight || isHighlighted ? 1 : dim;

            return (
              <div
                key={slotIdx}
                style={{
                  width: `${slotW}px`,
                  height: '100%',
                  borderRadius: `${radius}px`,
                  overflow: 'hidden',
                  opacity: slotOpacity,
                  outline: isHighlighted ? `2px solid ${accentCss}` : undefined,
                  outlineOffset: isHighlighted ? '-1px' : undefined,
                  backgroundColor: url ? undefined : 'rgba(128,128,128,0.12)',
                }}
              >
                {url && (
                  <img
                    src={url}
                    alt=""
                    draggable={false}
                    style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                  />
                )}
              </div>
            );
          })}
        </div>
      );
    }

    if (layer.type === 'text') {
      const textLayer = layer as TextLayer;
      const rendered = renderTemplate(textLayer.value ?? '', ctx);
      const size = Math.max(4, Math.min(96, textLayer.size ?? 12));
      const colorCss = rgbaToCss(
        resolveColor(textLayer.color ?? 'text', tokens, 0, eink),
        textCss
      );
      const align = textLayer.align ?? 'start';
      const justifyContent =
        align === 'center' ? 'center' : align === 'end' ? 'flex-end' : 'flex-start';
      const textAlign = align === 'center' ? 'center' : align === 'end' ? 'right' : 'left';
      const maxLines = Math.max(1, Math.min(8, Math.floor(textLayer.maxLines ?? 1)));

      return (
        <div
          key={idx}
          style={{
            ...baseStyle,
            display: 'flex',
            alignItems: 'center',
            justifyContent,
            overflow: 'hidden',
          }}
        >
          <div
            style={{
              width: '100%',
              fontSize: `${size}px`,
              lineHeight: 1.25,
              color: colorCss,
              fontFamily: resolveFontCss(textLayer.font, readerFontFamily),
              fontWeight: textLayer.weight ?? 400,
              fontStyle: textLayer.italic ? 'italic' : 'normal',
              letterSpacing:
                typeof textLayer.letterSpacing === 'number'
                  ? `${textLayer.letterSpacing}px`
                  : undefined,
              textAlign,
              whiteSpace: maxLines > 1 ? 'pre-line' : 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              display: maxLines > 1 ? '-webkit-box' : 'block',
              WebkitLineClamp: maxLines > 1 ? maxLines : undefined,
              WebkitBoxOrient: maxLines > 1 ? 'vertical' : undefined,
            }}
          >
            {rendered}
          </div>
        </div>
      );
    }

    return null;
  };

  return (
    <div
      style={{
        position: 'relative',
        width: `${width}px`,
        height: `${height}px`,
        backgroundColor: bgCss,
        overflow: 'hidden',
        userSelect: 'none',
      }}
    >
      {/* 1. Under-text layers (z < 0) */}
      {underLayers.map(renderLayer)}

      {/* 2. Reader text body */}
      <div
        style={{
          position: 'absolute',
          left: `${bodyBox.x}px`,
          top: `${bodyBox.y}px`,
          width: `${bodyBox.width}px`,
          height: `${bodyBox.height}px`,
          overflow: 'hidden',
          pointerEvents: 'none',
        }}
      >
        <div
          ref={colRef}
          style={{
            height: `${bodyBox.height}px`,
            columnWidth: `${colW}px`,
            columnGap: '0px',
            columnFill: 'auto',
            transform: `translateX(-${columnPageIndex * colW}px)`,
            color: textCss,
            fontFamily: readerFontFamily,
            fontSize: '17px',
            lineHeight: 1.65,
            textAlign: 'justify',
          }}
        >
          {paragraphs.map((p, i) => (
            <p
              key={i}
              style={{
                margin: '0 0 12px 0',
                textIndent: '1.25em',
              }}
            >
              {p}
            </p>
          ))}
        </div>
      </div>

      {/* 3. Over-text layers (z >= 0) */}
      {overLayers.map(renderLayer)}

      {/* 4. Optional simulated 24dp status bar */}
      {showStatusBar && (
        <div
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            right: 0,
            height: '24px',
            padding: '0 14px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            fontSize: '11px',
            fontWeight: 600,
            color: textCss,
            opacity: 0.75,
            backgroundColor: 'rgba(128,128,128,0.08)',
            pointerEvents: 'none',
          }}
        >
          <span>
            {String(ctx.timeHour).padStart(2, '0')}:
            {String(ctx.timeMinute % 60).padStart(2, '0')}
          </span>
          <span>5G · 92%</span>
        </div>
      )}
    </div>
  );
};
