import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Copy, Download } from 'lucide-react';

const SPEC_URL =
  'https://github.com/kychitoge/vbook-toolkit/releases/download/skin-reader/reader-skin.md';
const CHECKER_URL =
  'https://github.com/kychitoge/vbook-toolkit/releases/download/skin-reader/vbook_skin_check.py';

const AI_SKIN_PROMPT = `Read the attached \`reader-skin.md\` specification and turn the attached background image into a complete vBook reader skin package.

Requirements:
- Use \`minApp: 1\` by default; only set \`minApp: 2\` if you use Level 2 features (\`group\`, \`body.firstTop\`, \`when.if\`, \`time.text\`, \`battery\`, or expressions as values).
- Provide both \`en\` and \`vi\` in \`name\` (<= 20 chars) and \`description\`.
- Ensure text contrast >= 4.5:1 on every \`timeline\` stop and in the dark palette (\`when: { "dark": true }\`). Switch (<= 15 min) rather than blend between day and night.
- Keep the final package under 150 KB when possible.

Run these steps in your Python environment using the attached \`vbook_skin_check.py\`:
1. Build the skin folder (\`skin.json\` + optimized images).
2. Run \`python vbook_skin_check.py check <skin_dir>\` and resolve all errors and warnings.
3. Run \`python vbook_skin_check.py render <skin_dir> --out /tmp/skin_preview\`, inspect the rendered PNGs (day, night, opening page, two-page spread, E-ink), and refine layout or contrast if needed.
4. Run \`python vbook_skin_check.py preview <skin_dir>\` to generate \`preview.jpg\` (480x640).
5. Run \`python vbook_skin_check.py pack <skin_dir> <skin_id>.zip\` and provide the \`.zip\` file for download.`;

export const AiSkinKitAccordion: React.FC = () => {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const handleCopyPrompt = async () => {
    try {
      let ok = false;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(AI_SKIN_PROMPT);
        ok = true;
      } else {
        const ta = document.createElement('textarea');
        ta.value = AI_SKIN_PROMPT;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        try {
          ta.select();
          ok = document.execCommand('copy');
        } finally {
          document.body.removeChild(ta);
        }
      }
      if (ok) {
        setCopied(true);
        if (timerRef.current !== null) {
          window.clearTimeout(timerRef.current);
        }
        timerRef.current = window.setTimeout(() => {
          setCopied(false);
          timerRef.current = null;
        }, 2000);
      }
    } catch {
      // Ignore clipboard permission errors silently
    }
  };

  return (
    <details className="group border-y border-slate-200 dark:border-slate-800">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 py-4 text-sm font-bold text-slate-900 dark:text-slate-100 select-none [&::-webkit-details-marker]:hidden">
        <span>Tạo skin bằng AI</span>
        <ChevronDown className="h-4 w-4 flex-shrink-0 text-slate-500 transition-transform duration-200 group-open:rotate-180" />
      </summary>

      <div className="space-y-4 pb-5 pt-1 text-sm text-slate-600 dark:text-slate-400">
        <ol className="list-decimal space-y-1.5 pl-5">
          <li>Tải 2 tệp bên dưới.</li>
          <li>Gửi cả 2 tệp kèm ảnh nền lên ChatGPT, Claude hoặc Gemini.</li>
          <li>
            Dán câu lệnh mẫu để AI tạo, kiểm tra và đóng gói tệp{' '}
            <span className="font-mono text-xs text-slate-800 dark:text-slate-200">.zip</span>.
          </li>
        </ol>

        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          <a
            href={SPEC_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-secondary h-9 px-4 rounded-full text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Tải reader-skin.md</span>
          </a>

          <a
            href={CHECKER_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-secondary h-9 px-4 rounded-full text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Tải vbook_skin_check.py</span>
          </a>

          <button
            type="button"
            onClick={handleCopyPrompt}
            className="btn-primary h-9 px-4 rounded-full text-xs font-bold inline-flex items-center gap-1.5"
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5" />
                <span>Đã sao chép</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" />
                <span>Sao chép câu lệnh mẫu</span>
              </>
            )}
          </button>
        </div>
      </div>
    </details>
  );
};
