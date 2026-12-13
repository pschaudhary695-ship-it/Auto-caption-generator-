import React from "react";

interface TopBarProps {
  hasVideo: boolean;
  hasCaptions: boolean;
  isExporting: boolean;
  onTriggerUpload: () => void;
  onLoadSample: () => void;
  onDownloadSrt: () => void;
  onDownloadVtt: () => void;
  onOpenExport: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  hasVideo,
  hasCaptions,
  isExporting,
  onTriggerUpload,
  onLoadSample,
  onDownloadSrt,
  onDownloadVtt,
  onOpenExport,
}) => {
  return (
    <header className="h-14 border-b border-slate-800/80 bg-[#070B14] px-4 sm:px-6 flex items-center justify-between gap-4 sm:gap-8 shrink-0">
      {/* Zone 1: Single-line Brand Wordmark */}
      <a
        href="#top"
        onClick={(e) => e.preventDefault()}
        className="font-display text-lg font-bold tracking-tight text-slate-50 whitespace-nowrap shrink-0"
      >
        FrameType
      </a>

      {/* Zone 2: Clean Single-Line Nav Actions */}
      <nav className="flex items-center gap-3 sm:gap-6 text-xs sm:text-sm font-medium text-slate-400 overflow-x-auto">
        <button
          type="button"
          onClick={onTriggerUpload}
          className="hover:text-slate-100 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          Upload
        </button>
        <button
          type="button"
          onClick={onLoadSample}
          className="hover:text-slate-100 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          Sample
        </button>
        <button
          type="button"
          onClick={onDownloadSrt}
          disabled={!hasCaptions}
          className="hover:text-slate-100 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 disabled:opacity-35 disabled:pointer-events-none cursor-pointer"
        >
          SRT
        </button>
        <button
          type="button"
          onClick={onDownloadVtt}
          disabled={!hasCaptions}
          className="hidden sm:inline-flex hover:text-slate-100 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 disabled:opacity-35 disabled:pointer-events-none cursor-pointer"
        >
          VTT
        </button>
      </nav>

      {/* Zone 3: Single Primary Action */}
      <div className="flex items-center shrink-0">
        <button
          type="button"
          onClick={onOpenExport}
          disabled={!hasVideo || isExporting}
          className="px-3.5 sm:px-4 py-2 text-xs font-bold text-slate-950 bg-[#FFD629] rounded-lg hover:bg-amber-300 transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 disabled:pointer-events-none cursor-pointer"
        >
          {isExporting ? "Exporting..." : "Export Video"}
        </button>
      </div>
    </header>
  );
};
