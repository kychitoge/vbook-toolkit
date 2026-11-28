import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { DayPhase, ExprContext, SkinPackage } from '../../engine/skin/types';
import {
  quantizeMinute15,
  relativeLuminance,
  resolveColor,
  resolveTokens,
} from '../../engine/skin/color';
import {
  computeChapterSeed,
  DEFAULT_CHAPTER_POS,
  SAMPLE_BOOK_NAME,
  SAMPLE_CHAPTERS,
  TOTAL_BOOK_CHAPTERS,
} from '../../config/skinPreviewSample';
import { READER_FONT_MAP, SkinPage } from './SkinPage';
import { DevicePreset, ReaderControls } from './ReaderControls';
import { AlertCircle, Upload, X } from 'lucide-react';

interface SkinReaderProps {
  pkg: SkinPackage;
  onClose: () => void;
  onReloadFile: (file: File) => void;
  isReloading: boolean;
  reloadError: string | null;
  onDismissError: () => void;
}

function getPhase(hour: number): DayPhase {
  if (hour >= 5 && hour < 8) return 'dawn';
  if (hour >= 8 && hour < 17) return 'day';
  if (hour >= 17 && hour < 20) return 'dusk';
  return 'night';
}

function pickLocalized(val: Record<string, string> | string | undefined, fallback: string): string {
  if (!val) return fallback;
  if (typeof val === 'string') return val;
  return val.vi || val.en || Object.values(val)[0] || fallback;
}

export const SkinReader: React.FC<SkinReaderProps> = ({
  pkg,
  onClose,
  onReloadFile,
  isReloading,
  reloadError,
  onDismissError,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);

  const isInitialDesktop = typeof window !== 'undefined' && window.innerWidth >= 1024;

  const [stageSize, setStageSize] = useState(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 393,
    h: typeof window !== 'undefined' ? window.innerHeight : 852,
  }));

  const [preset, setPreset] = useState<DevicePreset>(() => (isInitialDesktop ? 'phone' : 'fit'));
  const [manualMinute, setManualMinute] = useState<number | null>(null);
  const [nowMinute, setNowMinute] = useState(() => {
    const d = new Date();
    return d.getHours() * 60 + d.getMinutes();
  });
  const [dark, setDark] = useState(false);
  const [eink, setEink] = useState(false);
  const [showStatusBar, setShowStatusBar] = useState(false);
  const [readerFont, setReaderFont] = useState<'serif' | 'sans' | 'mono'>('sans');
  const [controlsVisible, setControlsVisible] = useState<boolean>(isInitialDesktop);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);

  const [chapterPos, setChapterPos] = useState(DEFAULT_CHAPTER_POS);
  const [pageIdx, setPageIdx] = useState(0); // 0-based within chapter
  const [pageCount, setPageCount] = useState(1);

  const touchStartX = useRef<number | null>(null);

  // Lock body scroll while overlay is open
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  // Measure actual stage box (responds cleanly when right rail toggles or window resizes)
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setStageSize({ w: rect.width, h: rect.height });
      }
    };
    update();

    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(update);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);

  // Update real clock immediately and every 30s if in live mode
  useEffect(() => {
    if (manualMinute !== null) return;
    const syncNow = () => {
      const d = new Date();
      setNowMinute(d.getHours() * 60 + d.getMinutes());
    };
    syncNow();
    const id = window.setInterval(syncNow, 30000);
    return () => window.clearInterval(id);
  }, [manualMinute]);

  // Fullscreen state sync
  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement) {
        await containerRef.current?.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Ignore fullscreen denial
    }
  }, []);

  const activeChapter = SAMPLE_CHAPTERS[chapterPos] ?? SAMPLE_CHAPTERS[0];
  const isSpread = preset === 'tablet';
  const stepPages = isSpread ? 2 : 1;

  const goNext = useCallback(() => {
    if (pageIdx + stepPages < pageCount) {
      setPageIdx((p) => p + stepPages);
    } else if (chapterPos + 1 < SAMPLE_CHAPTERS.length) {
      setChapterPos((c) => c + 1);
      setPageIdx(0);
    }
  }, [pageIdx, stepPages, pageCount, chapterPos]);

  const goPrev = useCallback(() => {
    if (pageIdx > 0) {
      setPageIdx((p) => Math.max(0, p - stepPages));
    } else if (chapterPos > 0) {
      setChapterPos((c) => c - 1);
      setPageIdx(0);
    }
  }, [pageIdx, stepPages, chapterPos]);

  // Keyboard shortcuts (ignore modifiers and interactive form controls)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'Escape') {
        if (document.fullscreenElement) return;
        onClose();
        return;
      }
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === 'ArrowRight') {
        goNext();
      } else if (e.key === 'ArrowLeft') {
        goPrev();
      } else if (e.key === 'h' || e.key === 'H') {
        setControlsVisible((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [goNext, goPrev, onClose]);

  // Clamp pageIdx if pageCount shrinks on resize/preset change
  useEffect(() => {
    if (pageIdx >= pageCount) {
      setPageIdx(Math.max(0, pageCount - 1));
    }
  }, [pageCount, pageIdx]);

  // Dimensions & scaling based on actual stageSize (maximizes height on Desktop!)
  const { pageW, pageH, scale } = useMemo(() => {
    if (preset === 'fit') {
      return { pageW: Math.round(stageSize.w), pageH: Math.round(stageSize.h), scale: 1 };
    }
    const target =
      preset === 'phone'
        ? { w: 393, h: 852 }
        : preset === 'landscape'
        ? { w: 852, h: 393 }
        : { w: 640, h: 800 }; // tablet: 2 pages of 640x800 = 1280x800
    const totalW = isSpread ? target.w * 2 : target.w;
    const padX = 32;
    const padY = 32;
    const s = Math.min(1, (stageSize.w - padX) / totalW, (stageSize.h - padY) / target.h);
    return { pageW: target.w, pageH: target.h, scale: Math.max(0.2, s) };
  }, [preset, stageSize, isSpread]);

  const rawMinute = manualMinute ?? nowMinute;
  const effectiveMinute = quantizeMinute15(rawMinute);
  const timeText = useMemo(() => {
    const m = ((Math.trunc(rawMinute) % 1440) + 1440) % 1440;
    const hh = String(Math.floor(m / 60)).padStart(2, '0');
    const mm = String(m % 60).padStart(2, '0');
    return `${hh}:${mm}`;
  }, [rawMinute]);

  const buildCtx = useCallback(
    (pIdx0: number): ExprContext => {
      const clampedIdx0 = Math.max(0, Math.min(pageCount - 1, pIdx0));
      const hour = Math.floor(effectiveMinute / 60);
      const chapterProgress = pageCount <= 1 ? 1 : (clampedIdx0 + 1) / pageCount;
      const bookProgress =
        (activeChapter.index - 1 + chapterProgress) / TOTAL_BOOK_CHAPTERS;

      return {
        bookName: SAMPLE_BOOK_NAME,
        chapterTitle: activeChapter.title,
        chapterIndex: activeChapter.index,
        chapterCount: TOTAL_BOOK_CHAPTERS,
        pageIndex: clampedIdx0 + 1,
        pageCount,
        chapterProgress,
        bookProgress,
        chapterSeed: computeChapterSeed(SAMPLE_BOOK_NAME, activeChapter.title),
        first: clampedIdx0 === 0,
        dark,
        timeHour: hour,
        timeMinute: effectiveMinute,
        dayProgress: effectiveMinute / 1440,
        phase: getPhase(hour),
        timeText,
        battery: 92,
      };
    },
    [pageCount, effectiveMinute, activeChapter, dark, timeText]
  );

  const leftCtx = useMemo(() => buildCtx(pageIdx), [buildCtx, pageIdx]);
  const rightPageIdx = pageIdx + 1;
  const hasRightPage = isSpread && rightPageIdx < pageCount;
  const rightCtx = useMemo(
    () => buildCtx(hasRightPage ? rightPageIdx : pageIdx),
    [buildCtx, hasRightPage, rightPageIdx, pageIdx]
  );

  const leftTokens = useMemo(
    () =>
      resolveTokens(pkg.skin, {
        minute: effectiveMinute,
        dark,
        first: leftCtx.first,
        exprCtx: leftCtx,
      }),
    [pkg.skin, effectiveMinute, dark, leftCtx]
  );

  const rightTokens = useMemo(
    () =>
      isSpread
        ? resolveTokens(pkg.skin, {
            minute: effectiveMinute,
            dark,
            first: rightCtx.first,
            exprCtx: rightCtx,
          })
        : leftTokens,
    [isSpread, pkg.skin, effectiveMinute, dark, rightCtx, leftTokens]
  );

  // Adaptive backdrop based on resolved skin background luminance
  const isLightBackdrop = useMemo(() => {
    const bg = resolveColor('background', leftTokens, 0, eink);
    return bg ? relativeLuminance(bg) > 0.4 : true;
  }, [leftTokens, eink]);

  const handleStageClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = (e.clientX - rect.left) / rect.width;
    if (relX < 0.25) goPrev();
    else if (relX > 0.75) goNext();
    else setControlsVisible((v) => !v);
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.touches[0]?.clientX ?? null;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartX.current === null) return;
    const endX = e.changedTouches[0]?.clientX ?? touchStartX.current;
    const dx = endX - touchStartX.current;
    touchStartX.current = null;
    if (Math.abs(dx) > 40) {
      if (dx < 0) goNext();
      else goPrev();
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) onReloadFile(file);
  };

  const frameRadius =
    preset === 'phone' || preset === 'landscape'
      ? 'rounded-[24px]'
      : preset === 'tablet'
      ? 'rounded-xl'
      : '';

  const frameBorder = isLightBackdrop
    ? 'ring-1 ring-slate-900/12 shadow-[0_20px_50px_rgba(15,23,42,0.14)]'
    : 'ring-1 ring-white/15 shadow-[0_24px_60px_rgba(0,0,0,0.65)]';

  const skinTitle = pickLocalized(pkg.skin.name, pkg.skin.id);
  const skinMeta = `Mã: ${pkg.skin.id} · Phiên bản ${pkg.skin.version ?? 1}`;

  const overlay = (
    <div
      ref={containerRef}
      onDragOver={(e) => {
        if (!Array.from(e.dataTransfer.types).includes('Files')) return;
        e.preventDefault();
        setIsDragOver(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget.contains(e.relatedTarget as Node)) return;
        setIsDragOver(false);
      }}
      onDrop={handleDrop}
      className={`fixed inset-0 z-[60] flex h-screen w-screen overflow-hidden transition-colors duration-300 ${
        isLightBackdrop ? 'bg-[#eef2f6]' : 'bg-[#0b0f17]'
      }`}
    >
      {/* Left/Center Studio Stage */}
      <div
        ref={stageRef}
        onClick={handleStageClick}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        className="relative flex-1 min-w-0 h-full flex items-center justify-center overflow-hidden cursor-default"
      >
        {/* Floating error banner when hot-reload fails while controls are collapsed */}
        {reloadError && !controlsVisible && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="fixed top-4 left-1/2 -translate-x-1/2 z-[75] max-w-md rounded-full bg-rose-600 text-white px-4 py-2 text-xs font-medium shadow-xl inline-flex items-center gap-2"
          >
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span className="truncate">{reloadError}</span>
            <button
              type="button"
              onClick={onDismissError}
              className="p-0.5 rounded-full hover:bg-white/20 transition-colors"
              aria-label="Đóng thông báo lỗi"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        <div
          style={{
            transform: scale !== 1 ? `scale(${scale})` : undefined,
            transformOrigin: 'center center',
          }}
          className={`flex items-center justify-center ${
            preset !== 'fit' ? `${frameBorder} ${frameRadius} overflow-hidden` : ''
          }`}
        >
          <SkinPage
            pkg={pkg}
            width={pageW}
            height={pageH}
            tokens={leftTokens}
            ctx={leftCtx}
            eink={eink}
            showStatusBar={showStatusBar}
            readerFontFamily={READER_FONT_MAP[readerFont]}
            paragraphs={activeChapter.paragraphs}
            columnPageIndex={pageIdx}
            onPageCountMeasured={setPageCount}
          />

          {isSpread && (
            <div
              className={
                isLightBackdrop ? 'border-l border-black/15' : 'border-l border-white/15'
              }
            >
              <SkinPage
                pkg={pkg}
                width={pageW}
                height={pageH}
                tokens={rightTokens}
                ctx={rightCtx}
                eink={eink}
                showStatusBar={showStatusBar}
                readerFontFamily={READER_FONT_MAP[readerFont]}
                paragraphs={hasRightPage ? activeChapter.paragraphs : []}
                columnPageIndex={hasRightPage ? rightPageIdx : 0}
              />
            </div>
          )}
        </div>
      </div>

      {/* Right Inspector Rail (Desktop) / Bottom Sheet (Mobile) */}
      <ReaderControls
        visible={controlsVisible}
        onToggleVisible={() => setControlsVisible((v) => !v)}
        isLightBackdrop={isLightBackdrop}
        skinTitle={skinTitle}
        skinMeta={skinMeta}
        preset={preset}
        setPreset={setPreset}
        minute={manualMinute}
        effectiveMinute={effectiveMinute}
        setMinute={setManualMinute}
        dark={dark}
        setDark={setDark}
        eink={eink}
        setEink={setEink}
        showStatusBar={showStatusBar}
        setShowStatusBar={setShowStatusBar}
        readerFont={readerFont}
        setReaderFont={setReaderFont}
        isFullscreen={isFullscreen}
        onToggleFullscreen={toggleFullscreen}
        onPrev={goPrev}
        onNext={goNext}
        onClose={onClose}
        onReloadFile={onReloadFile}
        isReloading={isReloading}
        reloadError={reloadError}
        pageLabel={`Chương ${activeChapter.index} · ${pageIdx + 1}/${pageCount}`}
      />

      {/* Hot-drop visual indicator */}
      {isDragOver && (
        <div className="pointer-events-none fixed inset-3 z-[80] rounded-[28px] border-2 border-dashed border-brand-primary bg-sky-500/15 backdrop-blur-xs flex items-center justify-center">
          <div className="rounded-full bg-slate-900/90 text-white px-5 py-2.5 text-sm font-semibold inline-flex items-center gap-2 shadow-xl">
            <Upload className="h-4 w-4 text-sky-400" />
            <span>Thả tệp .zip hoặc skin.json để cập nhật</span>
          </div>
        </div>
      )}
    </div>
  );

  if (typeof document === 'undefined') return overlay;
  return createPortal(overlay, document.body);
};
