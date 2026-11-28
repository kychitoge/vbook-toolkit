import React, { useLayoutEffect, useRef } from 'react';
import {
  ExprContext,
  GroupLayer,
  ImageLayer,
  SetLayer,
  ShapeLayer,
  SkinLayer,
  SkinPackage,
  TextLayer,
  TextureLayer,
  TextureName,
} from '../../engine/skin/types';
import { Box, getAnchorBoxes, resolveRect } from '../../engine/skin/geometry';
import { resolveColor, rgbaToCss } from '../../engine/skin/color';
import { matchWhen } from '../../engine/skin/when';
import {
  evalNumericField,
  evalOptionalNumericField,
  evalStringField,
  evaluateNumber,
  renderTemplate,
} from '../../engine/skin/expression';
import { resolveGradient } from '../../engine/skin/gradient';
import {
  clampGroupRepeat,
  consumeLayerBudget,
  createRenderBudget,
  GroupCounter,
  MAX_GROUP_CHILDREN,
  MAX_GROUP_DEPTH,
  MAX_GROUP_DRAWN,
  MAX_PAGE_DRAWN,
} from '../../engine/skin/group';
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
const SUPPORTED_RENDER_TYPES = new Set(['image', 'shape', 'set', 'text', 'texture', 'group']);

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
  const normalAnchors = getAnchorBoxes(width, height, pkg.skin.body, false);
  const firstAnchors = getAnchorBoxes(width, height, pkg.skin.body, true);
  const anchors = ctx.first ? firstAnchors : normalAnchors;

  const normalBodyBox = normalAnchors.body;
  const pageBodyBox = anchors.body;
  const firstTopDelta = Math.max(0, firstAnchors.body.y - normalAnchors.body.y);
  const colW = Math.max(40, normalBodyBox.width);

  useLayoutEffect(() => {
    const el = colRef.current;
    if (!el || normalBodyBox.width <= 0 || !onPageCountMeasured) return;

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
  }, [
    width,
    height,
    normalBodyBox.width,
    normalBodyBox.height,
    firstTopDelta,
    colW,
    paragraphs,
    readerFontFamily,
    onPageCountMeasured,
  ]);

  const bgCss = rgbaToCss(resolveColor('background', tokens, 0, eink), '#f4efe4');
  const textCss = rgbaToCss(resolveColor('text', tokens, 0, eink), '#2a2420');
  const accentCss = rgbaToCss(resolveColor('accent', tokens, 0, eink), '#a0522d');

  // Filter & partition top-level layers
  const rawLayers = pkg.skin.layers ?? [];
  const visibleLayers: Array<{ layer: SkinLayer; z: number; idx: number }> = [];

  rawLayers.forEach((raw, idx) => {
    if (!raw || typeof raw !== 'object') return;
    const type = raw.type;
    if (typeof type !== 'string' || !SUPPORTED_RENDER_TYPES.has(type)) {
      return;
    }
    if (eink && (type === 'image' || type === 'set' || type === 'texture')) {
      return;
    }
    const opacity = evalNumericField(raw.opacity, ctx, 1);
    if (opacity <= 0) return;

    if (
      !matchWhen(raw.when, {
        first: ctx.first,
        dark: ctx.dark,
        minute: ctx.timeMinute,
        exprCtx: ctx,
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

  const pageBudget = createRenderBudget();

  const renderLayerNode = (
    layer: SkinLayer,
    key: string,
    anchorBox: Box,
    layerCtx: ExprContext,
    groupDepth: number,
    groupCounters: GroupCounter[]
  ): React.ReactNode => {
    if (!layer || typeof layer !== 'object') return null;
    if (typeof layer.type !== 'string' || !SUPPORTED_RENDER_TYPES.has(layer.type)) return null;
    if (eink && (layer.type === 'image' || layer.type === 'set' || layer.type === 'texture')) {
      return null;
    }

    // For nested layers inside a group, evaluate `when` with the copy's context (`i`, `n`)
    if (
      groupDepth > 0 &&
      !matchWhen(layer.when, {
        first: layerCtx.first,
        dark: layerCtx.dark,
        minute: layerCtx.timeMinute,
        exprCtx: layerCtx,
      })
    ) {
      return null;
    }

    const rawOpacity = evalNumericField(layer.opacity, layerCtx, 1);
    if (rawOpacity <= 0) return null;
    const opacity = Math.max(0, Math.min(1, rawOpacity));

    const rect = resolveRect(anchorBox, layer.rect, layerCtx);

    const baseStyle: React.CSSProperties = {
      position: 'absolute',
      left: `${rect.x}px`,
      top: `${rect.y}px`,
      width: `${rect.width}px`,
      height: `${rect.height}px`,
      opacity,
      pointerEvents: 'none',
    };

    if (layer.type === 'group') {
      const groupLayer = layer as GroupLayer;
      const nextDepth = groupDepth + 1;
      if (nextDepth > MAX_GROUP_DEPTH) return null;

      const rawChildren = Array.isArray(groupLayer.layers)
        ? groupLayer.layers.slice(0, MAX_GROUP_CHILDREN)
        : [];
      if (rawChildren.length === 0) return null;

      const repeat = clampGroupRepeat(evalNumericField(groupLayer.repeat, layerCtx, 1));
      if (repeat <= 0) return null;

      const myCounter: GroupCounter = { drawn: 0 };
      const nextCounters = [...groupCounters, myCounter];
      const localBox: Box = { x: 0, y: 0, width: rect.width, height: rect.height };
      const copies: React.ReactNode[] = [];

      for (let i = 0; i < repeat; i++) {
        if (pageBudget.pageDrawn >= MAX_PAGE_DRAWN || myCounter.drawn >= MAX_GROUP_DRAWN) {
          break;
        }
        const copyCtx: ExprContext = { ...layerCtx, i, n: repeat };
        const rotate = evalNumericField(groupLayer.rotate, copyCtx, 0);
        const scale = evalNumericField(groupLayer.scale, copyCtx, 1);
        const tx = evalNumericField(groupLayer.translateX, copyCtx, 0);
        const ty = evalNumericField(groupLayer.translateY, copyCtx, 0);

        const transforms: string[] = [];
        if (tx !== 0 || ty !== 0) transforms.push(`translate(${tx}px, ${ty}px)`);
        if (rotate !== 0) transforms.push(`rotate(${rotate}deg)`);
        if (scale !== 1) transforms.push(`scale(${scale})`);

        const childNodes: React.ReactNode[] = [];
        for (let cIdx = 0; cIdx < rawChildren.length; cIdx++) {
          if (pageBudget.pageDrawn >= MAX_PAGE_DRAWN || myCounter.drawn >= MAX_GROUP_DRAWN) {
            break;
          }
          const child = rawChildren[cIdx] as SkinLayer;
          const node = renderLayerNode(
            child,
            `${key}-r${i}-c${cIdx}`,
            localBox,
            copyCtx,
            nextDepth,
            nextCounters
          );
          if (node !== null) {
            childNodes.push(node);
          }
        }

        if (childNodes.length > 0) {
          copies.push(
            <div
              key={`${key}-copy-${i}`}
              style={{
                position: 'absolute',
                inset: 0,
                transformOrigin: 'center center',
                transform: transforms.length > 0 ? transforms.join(' ') : undefined,
                pointerEvents: 'none',
              }}
            >
              {childNodes}
            </div>
          );
        }
      }

      if (copies.length === 0) return null;
      return (
        <div key={key} style={baseStyle}>
          {copies}
        </div>
      );
    }

    // Leaf layer consumes 1 slot from page & ancestor group budgets (§6.6)
    if (!consumeLayerBudget(pageBudget, groupCounters)) {
      return null;
    }

    if (layer.type === 'image') {
      const imgLayer = layer as ImageLayer;
      const rawSrc = evalStringField(imgLayer.src, layerCtx);
      const safePath = normalizeSafePath(rawSrc);
      const url = safePath ? pkg.assets.get(safePath) : undefined;
      if (!url) return null;
      const fit = imgLayer.fit ?? 'crop';
      const objectFit = fit === 'contain' ? 'contain' : fit === 'fill' ? 'fill' : 'cover';
      return (
        <img
          key={key}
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
      const radius = Math.max(0, evalNumericField(texLayer.radius, layerCtx, 0));

      // Note: base paper is 100% opaque; `opacity` applies only to the grain overlay (§6.5 & texture spec)
      return (
        <div
          key={key}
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
      const strokeW = Math.max(0, evalNumericField(shapeLayer.strokeWidth, layerCtx, 1));
      const strokeToken = evalStringField(shapeLayer.stroke, layerCtx);
      const fillToken = evalStringField(shapeLayer.fill, layerCtx);
      const fillEndToken = evalStringField(shapeLayer.fillEnd, layerCtx);
      const rawGradient = evalStringField(shapeLayer.gradient, layerCtx);

      const strokeRgba = strokeToken ? resolveColor(strokeToken, tokens, 0, eink) : null;
      const fillRgba = fillToken ? resolveColor(fillToken, tokens, 0, eink) : null;
      const fillEndRgba = fillEndToken ? resolveColor(fillEndToken, tokens, 0, eink) : null;

      const strokeCss = strokeRgba ? rgbaToCss(strokeRgba) : undefined;
      const fillCss = fillRgba ? rgbaToCss(fillRgba) : undefined;
      const fillEndCss = fillEndRgba ? rgbaToCss(fillEndRgba) : undefined;
      const gradientCss = resolveGradient(rawGradient, tokens, eink);

      // §6.2: gradient wins over fill / fillEnd (and returns null on E-ink)
      const bgStyle =
        gradientCss ??
        (fillCss && fillEndCss
          ? `linear-gradient(to bottom, ${fillCss}, ${fillEndCss})`
          : fillCss);

      if (kind === 'line') {
        if (!strokeCss) return null;
        return (
          <div
            key={key}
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
          ? Math.max(0, Math.min(1, evaluateNumber(shapeLayer.progress, layerCtx, 0)))
          : 1;

      if (kind === 'circle') {
        const size = Math.min(rect.width, rect.height);
        return (
          <div
            key={key}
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

      const radius = Math.max(0, evalNumericField(shapeLayer.radius, layerCtx, 0));
      const drawnWidth = rect.width * progressRatio;
      if (shapeLayer.progress !== undefined && drawnWidth <= 0) {
        return null;
      }

      // §6.2: On a progress bar the gradient covers the whole box and the bar shows its share
      if (shapeLayer.progress !== undefined && gradientCss) {
        return (
          <div
            key={key}
            style={{
              ...baseStyle,
              width: `${drawnWidth}px`,
              borderRadius: radius > 0 ? `${radius}px` : undefined,
              overflow: 'hidden',
              border: strokeCss ? `${strokeW}px solid ${strokeCss}` : undefined,
              boxSizing: 'border-box',
            }}
          >
            <div
              style={{
                width: `${rect.width}px`,
                height: `${rect.height}px`,
                backgroundImage: gradientCss,
              }}
            />
          </div>
        );
      }

      return (
        <div
          key={key}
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
      const setName = evalStringField(setLayer.set, layerCtx);
      const setDef = setName ? pkg.skin.imageSets?.[setName] : undefined;
      if (!setDef || !setDef.pattern || !setDef.count || setDef.count < 1) return null;

      const setCount = Math.min(128, Math.floor(setDef.count));
      const rowCount = Math.max(
        1,
        Math.min(32, Math.floor(evalNumericField(setLayer.count, layerCtx, 1)))
      );
      const gap = evalNumericField(setLayer.gap, layerCtx, 4);
      const radius = Math.max(0, evalNumericField(setLayer.radius, layerCtx, 2));
      const dim = Math.max(0, Math.min(1, evalNumericField(setLayer.dim, layerCtx, 0.45)));
      const pickStart = Math.trunc(evaluateNumber(setLayer.pick, layerCtx, 0));
      const slotW = Math.max(0, (rect.width - gap * (rowCount - 1)) / rowCount);
      const highlightVal = evalOptionalNumericField(setLayer.highlight, layerCtx);
      const hasHighlight = highlightVal !== undefined;
      const highlightSlot = hasHighlight ? Math.trunc(highlightVal) : -1;

      return (
        <div
          key={key}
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
            const isHighlighted = hasHighlight && highlightSlot === slotIdx;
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
      const rendered = renderTemplate(textLayer.value ?? '', layerCtx);
      const size = Math.max(4, Math.min(96, evalNumericField(textLayer.size, layerCtx, 12)));
      const colorToken = evalStringField(textLayer.color ?? 'text', layerCtx);
      const colorCss = rgbaToCss(resolveColor(colorToken, tokens, 0, eink), textCss);
      const align = textLayer.align ?? 'start';
      const justifyContent =
        align === 'center' ? 'center' : align === 'end' ? 'flex-end' : 'flex-start';
      const textAlign = align === 'center' ? 'center' : align === 'end' ? 'right' : 'left';
      const maxLines = Math.max(
        1,
        Math.min(8, Math.floor(evalNumericField(textLayer.maxLines, layerCtx, 1)))
      );
      const weight = Math.max(
        100,
        Math.min(900, Math.round(evalNumericField(textLayer.weight, layerCtx, 400)))
      );
      const letterSpacing = evalOptionalNumericField(textLayer.letterSpacing, layerCtx);

      return (
        <div
          key={key}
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
              fontWeight: weight,
              fontStyle: textLayer.italic ? 'italic' : 'normal',
              letterSpacing: letterSpacing !== undefined ? `${letterSpacing}px` : undefined,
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

  const renderTopLayer = (item: { layer: SkinLayer; idx: number }) => {
    const defaultAnchor = item.layer.type === 'texture' ? 'body' : 'page';
    const anchorKey = item.layer.anchor ?? defaultAnchor;
    const anchorBox = anchors[anchorKey] ?? anchors.page;
    return renderLayerNode(item.layer, `L${item.idx}`, anchorBox, ctx, 0, []);
  };

  const isFirstPageView = ctx.first && columnPageIndex === 0;
  const bodyTransform = isFirstPageView
    ? firstTopDelta > 0
      ? `translate(0px, -${firstTopDelta}px)`
      : undefined
    : `translateX(-${columnPageIndex * colW}px)`;

  const statusTimeText =
    ctx.timeText ??
    `${String(ctx.timeHour).padStart(2, '0')}:${String(ctx.timeMinute % 60).padStart(2, '0')}`;
  const statusBattery =
    typeof ctx.battery === 'number' && Number.isFinite(ctx.battery) ? ctx.battery : 92;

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
      {underLayers.map(renderTopLayer)}

      {/* 2. Reader text body */}
      <div
        style={{
          position: 'absolute',
          left: `${pageBodyBox.x}px`,
          top: `${pageBodyBox.y}px`,
          width: `${pageBodyBox.width}px`,
          height: `${pageBodyBox.height}px`,
          overflow: 'hidden',
          pointerEvents: 'none',
        }}
      >
        <div
          ref={colRef}
          style={{
            height: `${normalBodyBox.height}px`,
            columnWidth: `${colW}px`,
            columnGap: '0px',
            columnFill: 'auto',
            transform: bodyTransform,
            color: textCss,
            fontFamily: readerFontFamily,
            fontSize: '17px',
            lineHeight: 1.65,
            textAlign: 'justify',
          }}
        >
          {firstTopDelta > 0 && paragraphs.length > 0 && (
            <div style={{ height: `${firstTopDelta}px`, width: '100%' }} aria-hidden="true" />
          )}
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
      {overLayers.map(renderTopLayer)}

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
          <span>{statusTimeText}</span>
          <span>5G · {statusBattery}%</span>
        </div>
      )}
    </div>
  );
};
