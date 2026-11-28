import React, { useEffect, useRef, useState } from 'react';
import { SkinPackage } from '../engine/skin/types';
import { loadSkinFile, revokeSkinPackage, validateSkinJson } from '../engine/skin/loader';
import { auditSkin } from '../engine/skin/audit';
import { SAMPLE_TEMPLATE_SKIN } from '../config/skinPreviewSample';
import { SkinDropzone } from '../components/skin-preview/SkinDropzone';
import { AiSkinKitAccordion } from '../components/skin-preview/AiSkinKitAccordion';
import { SkinReader } from '../components/skin-preview/SkinReader';
import { Eye, X } from 'lucide-react';

function pickLocalized(val: Record<string, string> | string | undefined, fallback: string): string {
  if (!val) return fallback;
  if (typeof val === 'string') return val;
  return val.vi || val.en || Object.values(val)[0] || fallback;
}

export const SkinPreviewPage: React.FC = () => {
  const [pkg, setPkg] = useState<SkinPackage | null>(null);
  const [isReaderOpen, setIsReaderOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);

  const loadIdRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    return () => {
      revokeSkinPackage(pkg);
    };
  }, [pkg]);

  const handleFileSelected = async (file: File) => {
    const reqId = ++loadIdRef.current;
    setIsLoading(true);
    setErrors([]);

    const result = await loadSkinFile(file);

    if (!mountedRef.current || reqId !== loadIdRef.current) {
      if (result.ok) revokeSkinPackage(result.pkg);
      return;
    }

    setIsLoading(false);

    if (!result.ok) {
      setErrors(result.errors);
      return;
    }

    const auditWarnings = auditSkin(result.pkg.skin, {
      isZip: file.name.toLowerCase().endsWith('.zip'),
      hasPreviewAsset: Boolean(result.pkg.previewUrl),
    });
    setPkg(result.pkg);
    setWarnings([...result.warnings, ...auditWarnings]);
    setIsReaderOpen(true);
  };

  const handleLoadSample = () => {
    loadIdRef.current++;
    setIsLoading(false);
    setErrors([]);
    const res = validateSkinJson(SAMPLE_TEMPLATE_SKIN);
    if (!res.ok) {
      setErrors(res.errors);
      return;
    }
    const auditWarnings = auditSkin(res.skin, { isZip: false });
    setPkg({
      skin: res.skin,
      assets: new Map(),
      previewUrl: null,
      zipSizeBytes: 0,
      unpackedSizeBytes: 0,
    });
    setWarnings([...res.warnings, ...auditWarnings]);
    setIsReaderOpen(true);
  };

  const handleClear = () => {
    loadIdRef.current++;
    setIsLoading(false);
    setPkg(null);
    setIsReaderOpen(false);
    setErrors([]);
    setWarnings([]);
  };

  const handleReopenReader = () => {
    setErrors([]);
    setIsReaderOpen(true);
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6 py-2">
      {/* Flat Page Header (no card wrapper) */}
      <div className="space-y-1.5">
        <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-slate-100 tracking-tight">
          Xem trước skin trình đọc vBook
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Xem trước giao diện skin vBook theo khung giờ, chế độ tối, E-ink và bố cục 2 trang.
        </p>
      </div>

      {/* Dropzone */}
      <SkinDropzone
        onFileSelected={handleFileSelected}
        onLoadSample={handleLoadSample}
        isLoading={isLoading}
        errors={errors}
        warnings={warnings}
      />

      {/* AI Skin Kit Accordion */}
      <AiSkinKitAccordion />

      {/* Flat metadata strip when a skin is loaded and overlay is closed */}
      {pkg && !isReaderOpen && (
        <div className="divide-y divide-slate-200 dark:divide-slate-800 border-y border-slate-200 dark:border-slate-800">
          <div className="flex flex-wrap items-center justify-between gap-3 py-4">
            <div className="space-y-0.5">
              <div className="text-base font-bold text-slate-900 dark:text-slate-100">
                {pickLocalized(pkg.skin.name, pkg.skin.id)}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Mã: <span className="font-mono">{pkg.skin.id}</span> · Phiên bản {pkg.skin.version ?? 1} · Tác giả: {pkg.skin.author || 'Không rõ'} · {pkg.assets.size} ảnh
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleReopenReader}
                className="btn-primary h-10 px-5 rounded-full text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Eye className="h-3.5 w-3.5" />
                <span>Mở xem trước</span>
              </button>
              <button
                type="button"
                onClick={handleClear}
                className="btn-secondary h-10 px-4 rounded-full text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <X className="h-3.5 w-3.5" />
                <span>Gỡ skin</span>
              </button>
            </div>
          </div>

          {pkg.skin.description && (
            <div className="py-3 text-sm text-slate-600 dark:text-slate-400">
              {pickLocalized(pkg.skin.description, '')}
            </div>
          )}
        </div>
      )}

      {/* Fullscreen Reader Overlay */}
      {pkg && isReaderOpen && (
        <SkinReader
          pkg={pkg}
          onClose={() => setIsReaderOpen(false)}
          onReloadFile={handleFileSelected}
          isReloading={isLoading}
          reloadError={errors[0] ?? null}
          onDismissError={() => setErrors([])}
        />
      )}
    </div>
  );
};
