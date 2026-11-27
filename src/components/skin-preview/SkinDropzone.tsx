import React, { useRef, useState } from 'react';
import { Upload, FileArchive, Sparkles, AlertCircle, AlertTriangle } from 'lucide-react';

interface SkinDropzoneProps {
  onFileSelected: (file: File) => void;
  onLoadSample: () => void;
  isLoading: boolean;
  errors: string[];
  warnings: string[];
}

export const SkinDropzone: React.FC<SkinDropzoneProps> = ({
  onFileSelected,
  onLoadSample,
  isLoading,
  errors,
  warnings,
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [isDragOver, setIsDragOver] = useState(false);

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) onFileSelected(file);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) onFileSelected(file);
    e.target.value = '';
  };

  return (
    <div className="space-y-5">
      {/* Single flat dropzone directly on page background (no nested cards) */}
      <div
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
        onClick={() => inputRef.current?.click()}
        className={`cursor-pointer rounded-[32px] border-2 border-dashed px-4 py-10 sm:px-6 sm:py-14 text-center transition-colors ${
          isDragOver
            ? 'border-brand-primary bg-sky-50/60 dark:bg-sky-950/30'
            : 'border-slate-300 dark:border-slate-700 hover:border-brand-primary/70 dark:hover:border-sky-500/60'
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          accept=".zip,.json,application/zip,application/json"
          onChange={handleFileChange}
          className="hidden"
        />

        <div className="mx-auto flex max-w-md flex-col items-center gap-4">
          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-sky-50 dark:bg-sky-950/60 text-brand-primary">
            {isLoading ? (
              <FileArchive className="h-7 w-7 animate-pulse" />
            ) : (
              <Upload className="h-7 w-7" />
            )}
          </div>

          <div className="space-y-1.5">
            <p className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100">
              {isLoading ? 'Đang tải skin…' : 'Kéo tệp .zip hoặc skin.json vào đây'}
            </p>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
              Hỗ trợ gói .zip (tối đa 32 MB) và tệp skin.json.
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                inputRef.current?.click();
              }}
              className="btn-primary h-11 px-6 rounded-full text-sm font-bold inline-flex items-center gap-2"
            >
              <FileArchive className="h-4 w-4" />
              <span>Chọn tệp skin</span>
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onLoadSample();
              }}
              className="btn-secondary h-11 px-5 rounded-full text-sm font-semibold inline-flex items-center gap-2"
            >
              <Sparkles className="h-4 w-4 text-brand-primary" />
              <span>Dùng skin mẫu</span>
            </button>
          </div>
        </div>
      </div>

      {/* Flat validation errors */}
      {errors.length > 0 && (
        <div className="divide-y divide-rose-200/70 dark:divide-rose-900/60 border-y border-rose-200 dark:border-rose-900/70">
          {errors.map((err, i) => (
            <div key={i} className="flex items-start gap-2.5 py-3 text-sm text-rose-700 dark:text-rose-300">
              <AlertCircle className="h-4 w-4 mt-0.5 flex-shrink-0" />
              <span>{err}</span>
            </div>
          ))}
        </div>
      )}

      {/* Flat validation warnings */}
      {warnings.length > 0 && errors.length === 0 && (
        <div className="divide-y divide-amber-200/70 dark:divide-amber-900/60 border-y border-amber-200 dark:border-amber-900/70">
          {warnings.map((warn, i) => (
            <div key={i} className="flex items-start gap-2.5 py-2.5 text-xs sm:text-sm text-amber-700 dark:text-amber-300">
              <AlertTriangle className="h-4 w-4 mt-0.5 flex-shrink-0" />
              <span>{warn}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
