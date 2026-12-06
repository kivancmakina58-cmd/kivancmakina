import { useEffect, useState } from 'react';
import { Download, FileText, X, ZoomIn, ZoomOut } from 'lucide-react';
import type { ReportPdfDocument } from '../lib/reportPdf';

interface ReportPdfPreviewModalProps {
  doc: ReportPdfDocument | null;
  onClose: () => void;
  onDownload: (doc: ReportPdfDocument) => void;
}

export function ReportPdfPreviewModal({
  doc,
  onClose,
  onDownload,
}: ReportPdfPreviewModalProps) {
  const [zoomed, setZoomed] = useState(false);

  useEffect(() => {
    if (!doc) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [doc, onClose]);

  if (!doc) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-slate-950/80 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {/* Viewer Top Bar */}
      <div className="bg-slate-900 border-b border-slate-800 px-5 py-3 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-lg bg-rose-500/15 border border-rose-500/30 flex items-center justify-center text-rose-400 shrink-0">
            <FileText className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-sm font-display font-bold text-white truncate">
                {doc.title}
              </h3>
              <span className="px-2 py-0.5 text-[11px] font-mono font-semibold bg-slate-800 text-slate-200 border border-slate-700 rounded">
                {doc.pageDataUrls.length} Sayfa ·{' '}
                {doc.orientation === 'landscape' ? 'A4 Yatay' : 'A4 Dikey'}
              </span>
            </div>
            <p className="text-xs text-slate-400 truncate mt-0.5">
              {doc.subtitle}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setZoomed((z) => !z)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg cursor-pointer whitespace-nowrap"
          >
            {zoomed ? (
              <ZoomOut className="w-3.5 h-3.5" />
            ) : (
              <ZoomIn className="w-3.5 h-3.5" />
            )}
            <span>{zoomed ? 'Sayfaya Sığdır' : 'Yakınlaştır'}</span>
          </button>

          <button
            type="button"
            onClick={() => onDownload(doc)}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 rounded-lg cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>PDF İndir</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Önizlemeyi kapat"
            className="inline-flex items-center justify-center w-9 h-9 text-slate-300 hover:text-white bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Scrollable Pages Stage */}
      <div
        className="flex-1 overflow-auto p-6 space-y-6"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        {doc.pageDataUrls.map((url, idx) => (
          <div
            key={idx}
            className={`mx-auto bg-white shadow-2xl rounded-sm overflow-hidden border border-slate-300 ${
              zoomed
                ? doc.orientation === 'landscape'
                  ? 'w-[1400px]'
                  : 'w-[1050px]'
                : doc.orientation === 'landscape'
                  ? 'max-w-[1120px] w-full'
                  : 'max-w-[820px] w-full'
            }`}
          >
            <img
              src={url}
              alt={`${doc.title} - Sayfa ${idx + 1}`}
              className="w-full h-auto block select-none"
            />
          </div>
        ))}
      </div>
    </div>
  );
}
