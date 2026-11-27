import React, { useRef } from 'react';
import {
  Moon,
  Sun,
  Maximize,
  Minimize,
  X,
  Clock,
  Smartphone,
  Tablet,
  Monitor,
  PanelRightClose,
  PanelRightOpen,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Upload,
  AlertCircle,
  SlidersHorizontal,
} from 'lucide-react';

export type DevicePreset = 'fit' | 'phone' | 'landscape' | 'tablet';

interface ReaderControlsProps {
  visible: boolean;
  onToggleVisible: () => void;
  isLightBackdrop: boolean;
  skinTitle: string;
  skinMeta: string;
  preset: DevicePreset;
  setPreset: (p: DevicePreset) => void;
  minute: number | null;
  effectiveMinute: number;
  setMinute: (m: number | null) => void;
  dark: boolean;
  setDark: (d: boolean) => void;
  eink: boolean;
  setEink: (e: boolean) => void;
  showStatusBar: boolean;
  setShowStatusBar: (s: boolean) => void;
  readerFont: 'serif' | 'sans' | 'mono';
  setReaderFont: (f: 'serif' | 'sans' | 'mono') => void;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  onPrev: () => void;
  onNext: () => void;
  onClose: () => void;
  onReloadFile: (file: File) => void;
  isReloading: boolean;
  reloadError: string | null;
  pageLabel: string;
}

function formatHHMM(minute: number): string {
  const m = ((minute % 1440) + 1440) % 1440;
  const hh = Math.floor(m / 60);
  const mm = m % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export const ReaderControls: React.FC<ReaderControlsProps> = ({
  visible,
  onToggleVisible,
  isLightBackdrop,
  skinTitle,
  skinMeta,
  preset,
  setPreset,
  minute,
  effectiveMinute,
  setMinute,
  dark,
  setDark,
  eink,
  setEink,
  showStatusBar,
  setShowStatusBar,
  readerFont,
  setReaderFont,
  isFullscreen,
  onToggleFullscreen,
  onPrev,
  onNext,
  onClose,
  onReloadFile,
  isReloading,
  reloadError,
  pageLabel,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const sliderValue = minute ?? effectiveMinute;

  const railTheme = isLightBackdrop
    ? 'bg-white/95 text-slate-900 border-slate-200/90'
    : 'bg-slate-900/95 text-slate-100 border-white/10';
  const dividerClass = isLightBackdrop ? 'divide-slate-200/80' : 'divide-white/10';
  const mutedText = isLightBackdrop ? 'text-slate-500' : 'text-slate-400';
  const subtleBtn = isLightBackdrop
    ? 'bg-slate-100 text-slate-700 hover:bg-slate-200/80'
    : 'bg-white/10 text-slate-200 hover:bg-white/15';
  const iconBtn = isLightBackdrop
    ? 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
    : 'text-slate-300 hover:bg-white/10 hover:text-white';
  const floatPillTheme = isLightBackdrop
    ? 'bg-white/90 hover:bg-white text-slate-800 border-slate-200 shadow-lg'
    : 'bg-slate-900/85 hover:bg-slate-900 text-white border-white/15 shadow-lg';

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) onReloadFile(file);
    e.target.value = '';
  };

  // Single hoisted file input (avoids duplicate ref across desktop/mobile branches)
  const hiddenInput = (
    <input
      ref={fileInputRef}
      type="file"
      accept=".zip,.json,application/zip,application/json"
      onChange={handleFileChange}
      className="hidden"
    />
  );

  if (!visible) {
    return (
      <>
        {hiddenInput}
        {/* Desktop top-right restore button */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleVisible();
          }}
          className={`hidden lg:inline-flex fixed top-4 right-4 z-[70] rounded-full backdrop-blur-md border px-3.5 py-2 text-xs font-medium items-center gap-1.5 transition-colors ${floatPillTheme}`}
          title="Hiện bảng điều khiển (H)"
        >
          <PanelRightOpen className="h-3.5 w-3.5" />
          <span>Điều khiển</span>
        </button>

        {/* Mobile bottom-right restore button */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleVisible();
          }}
          className={`lg:hidden fixed bottom-4 right-4 z-[70] rounded-full backdrop-blur-md border px-3.5 py-2 text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${floatPillTheme}`}
          title="Hiện bảng điều khiển (H)"
        >
          <SlidersHorizontal className="h-3.5 w-3.5" />
          <span>Điều khiển</span>
        </button>
      </>
    );
  }

  const panelContent = (
    <div className={`flex flex-col h-full divide-y ${dividerClass} text-xs`}>
      {/* 1. Header: Skin identity + Fullscreen, Collapse & Close */}
      <div className="px-4 py-3 flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="text-sm font-bold truncate">{skinTitle}</div>
          <div className={`text-[11px] truncate ${mutedText}`}>{skinMeta}</div>
        </div>
        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={onToggleFullscreen}
            className={`p-1.5 rounded-lg transition-colors ${iconBtn}`}
            title={isFullscreen ? 'Thoát toàn màn hình' : 'Toàn màn hình'}
            aria-label={isFullscreen ? 'Thoát toàn màn hình' : 'Toàn màn hình'}
          >
            {isFullscreen ? <Minimize className="h-4 w-4" /> : <Maximize className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={onToggleVisible}
            className={`p-1.5 rounded-lg transition-colors ${iconBtn}`}
            title="Thu gọn bảng điều khiển (H)"
            aria-label="Thu gọn bảng điều khiển"
          >
            <PanelRightClose className="h-4 w-4 hidden lg:block" />
            <ChevronDown className="h-4 w-4 lg:hidden" />
          </button>
          <button
            type="button"
            onClick={onClose}
            className={`inline-flex p-1.5 rounded-lg transition-colors ${iconBtn}`}
            title="Đóng xem trước (Esc)"
            aria-label="Đóng xem trước"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* 2. Hot-reload skin */}
      <div className="px-4 py-3 space-y-2">
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={isReloading}
          title="Chọn hoặc kéo tệp .zip / skin.json vào khung xem trước"
          className={`w-full py-2 px-3 rounded-xl font-semibold inline-flex items-center justify-center gap-2 transition-colors ${subtleBtn}`}
        >
          <Upload className="h-3.5 w-3.5" />
          <span>{isReloading ? 'Đang tải skin…' : 'Đổi skin'}</span>
        </button>
        {reloadError && (
          <div className="flex items-start gap-1.5 text-[11px] text-rose-500 pt-0.5">
            <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
            <span>{reloadError}</span>
          </div>
        )}
      </div>

      {/* 3. Viewport presets */}
      <div className="px-4 py-3 space-y-2">
        <div className={`text-[11px] font-semibold uppercase tracking-wider ${mutedText}`}>
          Khung hiển thị
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {(
            [
              { id: 'phone', label: 'Dọc', icon: Smartphone },
              { id: 'landscape', label: 'Ngang', icon: Smartphone },
              { id: 'tablet', label: '2 trang', icon: Tablet },
              { id: 'fit', label: 'Toàn khung', icon: Monitor },
            ] as const
          ).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              aria-pressed={preset === id}
              onClick={() => setPreset(id)}
              className={`py-2 px-2.5 rounded-xl font-medium inline-flex items-center justify-center gap-1.5 transition-colors ${
                preset === id ? 'bg-brand-primary text-white' : subtleBtn
              }`}
            >
              <Icon className={`h-3.5 w-3.5 ${id === 'landscape' ? 'rotate-90' : ''}`} />
              <span>{label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* 4. Time of day */}
      <div className="px-4 py-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className={`text-[11px] font-semibold uppercase tracking-wider ${mutedText}`}>
            Khung giờ
          </span>
          {minute === null ? (
            <span className="inline-flex items-center gap-1 font-mono text-[11px] text-emerald-600 dark:text-emerald-400">
              <Clock className="h-3 w-3" />
              <span>Hiện tại · {formatHHMM(effectiveMinute)}</span>
            </span>
          ) : (
            <div className="inline-flex items-center gap-1.5">
              <span className="font-mono text-[11px] text-sky-600 dark:text-sky-400">
                {formatHHMM(minute)}
              </span>
              <button
                type="button"
                onClick={() => setMinute(null)}
                className={`px-2 py-0.5 rounded-full text-[11px] font-medium transition-colors ${subtleBtn}`}
                title="Đồng bộ theo giờ hiện tại"
              >
                Đặt lại
              </button>
            </div>
          )}
        </div>
        <input
          type="range"
          min={0}
          max={1425}
          step={15}
          value={sliderValue}
          onChange={(e) => setMinute(Number(e.target.value))}
          className="w-full accent-brand-primary cursor-pointer"
          aria-label="Khung giờ trong ngày"
        />
        <div className={`flex justify-between text-[10px] font-mono ${mutedText}`}>
          <span>00:00</span>
          <span>06:00</span>
          <span>12:00</span>
          <span>18:00</span>
          <span>23:45</span>
        </div>
      </div>

      {/* 5. Display modes */}
      <div className="px-4 py-3 space-y-2">
        <div className={`text-[11px] font-semibold uppercase tracking-wider ${mutedText}`}>
          Hiển thị
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          <button
            type="button"
            aria-pressed={dark}
            onClick={() => setDark(!dark)}
            className={`py-2 px-2 rounded-xl font-medium inline-flex items-center justify-center gap-1 transition-colors ${
              dark ? 'bg-brand-primary text-white' : subtleBtn
            }`}
            title={dark ? 'Tắt chế độ tối' : 'Bật chế độ tối'}
          >
            {dark ? <Moon className="h-3.5 w-3.5" /> : <Sun className="h-3.5 w-3.5" />}
            <span>Tối</span>
          </button>
          <button
            type="button"
            aria-pressed={eink}
            onClick={() => setEink(!eink)}
            className={`py-2 px-2 rounded-xl font-medium inline-flex items-center justify-center transition-colors ${
              eink ? 'bg-brand-primary text-white' : subtleBtn
            }`}
            title={eink ? 'Tắt chế độ E-ink' : 'Bật chế độ E-ink'}
          >
            E-ink
          </button>
          <button
            type="button"
            aria-pressed={showStatusBar}
            onClick={() => setShowStatusBar(!showStatusBar)}
            className={`py-2 px-2 rounded-xl font-medium inline-flex items-center justify-center transition-colors ${
              showStatusBar ? 'bg-brand-primary text-white' : subtleBtn
            }`}
            title={showStatusBar ? 'Ẩn thanh trạng thái' : 'Hiện thanh trạng thái'}
          >
            <span>Trạng thái</span>
          </button>
        </div>
      </div>

      {/* 6. Reading & Pagination */}
      <div className="px-4 py-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className={`text-[11px] font-semibold uppercase tracking-wider ${mutedText}`}>
            Đọc thử
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onPrev}
              className={`p-1 rounded-lg transition-colors ${iconBtn}`}
              title="Trang trước"
              aria-label="Trang trước"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="font-mono text-[11px] text-center">{pageLabel}</span>
            <button
              type="button"
              onClick={onNext}
              className={`p-1 rounded-lg transition-colors ${iconBtn}`}
              title="Trang sau"
              aria-label="Trang sau"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          {(
            [
              { id: 'sans', label: 'Sans' },
              { id: 'serif', label: 'Serif' },
              { id: 'mono', label: 'Mono' },
            ] as const
          ).map(({ id, label }) => (
            <button
              key={id}
              type="button"
              aria-pressed={readerFont === id}
              onClick={() => setReaderFont(id)}
              className={`py-1.5 px-2 rounded-xl font-medium transition-colors ${
                readerFont === id ? 'bg-brand-primary text-white' : subtleBtn
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );

  return (
    <>
      {hiddenInput}

      {/* Desktop: Flat right-side inspector rail */}
      <aside
        onClick={(e) => e.stopPropagation()}
        className={`hidden lg:flex flex-col w-[300px] shrink-0 h-full border-l backdrop-blur-md overflow-y-auto transition-colors duration-300 ${railTheme}`}
      >
        {panelContent}
      </aside>

      {/* Mobile: Bottom sheet drawer */}
      <div
        onClick={(e) => {
          e.stopPropagation();
          onToggleVisible();
        }}
        className="lg:hidden fixed inset-0 z-[70] flex flex-col justify-end bg-black/50 backdrop-blur-[2px]"
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className={`w-full max-h-[80vh] rounded-t-2xl border-t shadow-2xl overflow-y-auto ${railTheme}`}
        >
          {panelContent}
        </div>
      </div>
    </>
  );
};
