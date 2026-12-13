import React, { useMemo, useState } from "react";
import {
  Plus,
  Trash2,
  Scissors,
  Languages,
  Wand2,
  Play,
  Loader2,
  AlertCircle,
  Undo2,
  Redo2,
  SlidersHorizontal,
  Sparkles,
  Check,
  X,
  User,
} from "lucide-react";
import type {
  CaptionCue,
  CaptionWordTiming,
  FillerWordMatch,
  UploadProgressState,
} from "../types/studio";
import { formatBytesCompact } from "../utils/resumableUpload";
import {
  detectFillerWords,
  formatTimestamp,
  getCueTimedWords,
  parseTimestampInput,
} from "../utils/subtitles";

const LANGUAGES = [
  "Original (Auto-detect)",
  "English",
  "Spanish",
  "French",
  "German",
  "Hindi",
  "Japanese",
  "Portuguese",
  "Korean",
];

const TRANSLATE_LANGUAGES = LANGUAGES.filter(
  (l) => l !== "Original (Auto-detect)"
);

interface CaptionsPanelProps {
  hasVideo: boolean;
  cues: CaptionCue[];
  currentTime: number;
  selectedCueId: string | null;
  detectedLanguage: string | null;
  videoSummary: string | null;
  isGenerating: boolean;
  isTranslating: boolean;
  errorMsg: string | null;
  canUndo: boolean;
  canRedo: boolean;
  autosavedAt: string | null;
  uploadProgress: UploadProgressState;
  onUndo: () => void;
  onRedo: () => void;
  onPauseUpload: () => void;
  onResumeUpload: () => void;
  onGenerateCaptions: (opts: {
    language: string;
    pacing: string;
    includeSpeakers: boolean;
  }) => void;
  onTranslateCaptions: (targetLanguage: string) => void;
  onUpdateCue: (id: string, patch: Partial<CaptionCue>) => void;
  onUpdateCueWords: (id: string, words: CaptionWordTiming[]) => void;
  onDeleteCue: (id: string) => void;
  onSplitCue: (id: string) => void;
  onAddCueAtPlayhead: () => void;
  onSeekToCue: (cue: CaptionCue) => void;
  onRemoveFillers: (matches: FillerWordMatch[]) => void;
}

export const CaptionsPanel: React.FC<CaptionsPanelProps> = ({
  hasVideo,
  cues,
  currentTime,
  selectedCueId,
  detectedLanguage,
  videoSummary,
  isGenerating,
  isTranslating,
  errorMsg,
  canUndo,
  canRedo,
  autosavedAt,
  uploadProgress,
  onUndo,
  onRedo,
  onPauseUpload,
  onResumeUpload,
  onGenerateCaptions,
  onTranslateCaptions,
  onUpdateCue,
  onUpdateCueWords,
  onDeleteCue,
  onSplitCue,
  onAddCueAtPlayhead,
  onSeekToCue,
  onRemoveFillers,
}) => {
  const [language, setLanguage] = useState("Original (Auto-detect)");
  const [pacing, setPacing] = useState("balanced");
  const [includeSpeakers, setIncludeSpeakers] = useState(true);
  const [translateTarget, setTranslateTarget] = useState("Spanish");

  const [expandedWordCueId, setExpandedWordCueId] = useState<string | null>(
    null
  );
  const [showFillerReview, setShowFillerReview] = useState(false);
  const [ignoredFillerKeys, setIgnoredFillerKeys] = useState<Set<string>>(
    () => new Set()
  );
  const [selectedFillerKeys, setSelectedFillerKeys] = useState<Set<string>>(
    () => new Set()
  );

  const detectedFillers = useMemo(() => {
    return detectFillerWords(cues).filter((m) => !ignoredFillerKeys.has(m.key));
  }, [cues, ignoredFillerKeys]);

  const toggleFillerSelection = (key: string) => {
    setSelectedFillerKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleOpenFillerReview = () => {
    if (!showFillerReview) {
      setSelectedFillerKeys(new Set(detectedFillers.map((m) => m.key)));
    }
    setShowFillerReview((v) => !v);
  };

  const handleWordEdit = (
    cue: CaptionCue,
    wordIdx: number,
    patch: Partial<CaptionWordTiming>
  ) => {
    const words = getCueTimedWords(cue);
    const updated = words.map((w, idx) =>
      idx === wordIdx ? { ...w, ...patch } : w
    );
    onUpdateCueWords(cue.id, updated);
  };

  const handleDeleteWord = (cue: CaptionCue, wordIdx: number) => {
    const words = getCueTimedWords(cue);
    if (words.length <= 1) return;
    const remaining = words.filter((_, idx) => idx !== wordIdx);
    onUpdateCueWords(cue.id, remaining);
  };

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* AI Caption Generation Controls */}
      <div className="p-4 border-b border-slate-800/80 space-y-3 shrink-0">
        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className="block text-xs text-slate-400 mb-1">
              Caption Language
            </label>
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              className="w-full h-9 px-2.5 text-xs bg-slate-900 border border-slate-700/80 rounded-lg text-slate-100 focus:outline-none focus:border-amber-500"
            >
              {LANGUAGES.map((lang) => (
                <option key={lang} value={lang}>
                  {lang}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">
              Cue Pacing
            </label>
            <select
              value={pacing}
              onChange={(e) => setPacing(e.target.value)}
              className="w-full h-9 px-2.5 text-xs bg-slate-900 border border-slate-700/80 rounded-lg text-slate-100 focus:outline-none focus:border-amber-500"
            >
              <option value="balanced">Balanced (5–10 words)</option>
              <option value="short-punchy">Short &amp; Punchy (2–5 words)</option>
              <option value="verbatim">Full Sentences</option>
            </select>
          </div>
        </div>

        <div className="flex items-center justify-between gap-3">
          <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={includeSpeakers}
              onChange={(e) => setIncludeSpeakers(e.target.checked)}
              className="rounded border-slate-600 bg-slate-900 text-amber-500 focus:ring-amber-500"
            />
            Detect speakers
          </label>

          <button
            type="button"
            disabled={!hasVideo || isGenerating}
            onClick={() =>
              onGenerateCaptions({ language, pacing, includeSpeakers })
            }
            className="px-4 py-2 text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap disabled:opacity-40 disabled:pointer-events-none cursor-pointer"
          >
            {isGenerating ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Transcribing...
              </>
            ) : (
              <>
                <Wand2 className="w-3.5 h-3.5" />
                Auto-Caption Video
              </>
            )}
          </button>
        </div>

        {uploadProgress.phase !== "idle" && (
          <div className="p-2.5 rounded-lg bg-slate-900/90 border border-slate-800 space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-slate-200 font-medium truncate">
                {uploadProgress.stageLabel}
              </span>
              <span className="font-mono tabular-nums text-[#FFD629] shrink-0">
                {uploadProgress.percent}%
              </span>
            </div>
            <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-[#FFD629] transition-all duration-150"
                style={{ width: `${uploadProgress.percent}%` }}
              />
            </div>
            <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400">
              <span className="font-mono tabular-nums">
                {formatBytesCompact(uploadProgress.uploadedBytes)} /{" "}
                {formatBytesCompact(uploadProgress.totalBytes)}
              </span>
              {uploadProgress.phase === "uploading" && (
                <button
                  type="button"
                  onClick={onPauseUpload}
                  className="px-2 py-0.5 text-[11px] font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded cursor-pointer"
                >
                  Pause
                </button>
              )}
              {(uploadProgress.phase === "paused" ||
                (uploadProgress.phase === "error" && uploadProgress.canResume)) && (
                <button
                  type="button"
                  onClick={onResumeUpload}
                  className="px-2.5 py-0.5 text-[11px] font-semibold text-slate-950 bg-[#FFD629] hover:bg-amber-300 rounded cursor-pointer"
                >
                  Resume Upload
                </button>
              )}
            </div>
          </div>
        )}

        {errorMsg && (
          <div className="p-2.5 rounded-lg bg-red-950/50 border border-red-800/70 text-xs text-red-200 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {(detectedLanguage || videoSummary || autosavedAt) && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400 leading-relaxed pt-0.5">
            <div className="min-w-0">
              {detectedLanguage && (
                <span className="text-slate-300 font-medium">
                  {detectedLanguage}
                </span>
              )}
              {detectedLanguage && videoSummary && (
                <span aria-hidden="true" className="mx-1.5">
                  ·
                </span>
              )}
              {videoSummary && <span>{videoSummary}</span>}
            </div>
            {autosavedAt && (
              <span className="text-[11px] text-slate-500 whitespace-nowrap">
                Autosaved {autosavedAt}
              </span>
            )}
          </div>
        )}
      </div>

      {/* Undo/Redo, Translate, Filler Review & Add Cue Toolbar */}
      <div className="px-3.5 py-2.5 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-2 bg-slate-900/30 shrink-0">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onUndo}
            disabled={!canUndo}
            title="Undo (Ctrl+Z)"
            aria-label="Undo edit"
            className="h-8 w-8 flex items-center justify-center rounded-md bg-slate-900 border border-slate-800 text-slate-300 hover:text-slate-50 hover:border-slate-700 disabled:opacity-30 disabled:pointer-events-none cursor-pointer"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onRedo}
            disabled={!canRedo}
            title="Redo (Ctrl+Shift+Z)"
            aria-label="Redo edit"
            className="h-8 w-8 flex items-center justify-center rounded-md bg-slate-900 border border-slate-800 text-slate-300 hover:text-slate-50 hover:border-slate-700 disabled:opacity-30 disabled:pointer-events-none cursor-pointer"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>

          <select
            value={translateTarget}
            onChange={(e) => setTranslateTarget(e.target.value)}
            disabled={cues.length === 0}
            aria-label="Translate captions to"
            className="h-8 ml-1 px-2 text-xs bg-slate-900 border border-slate-700/80 rounded-md text-slate-200 disabled:opacity-40"
          >
            {TRANSLATE_LANGUAGES.map((lang) => (
              <option key={lang} value={lang}>
                {lang}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={cues.length === 0 || isTranslating}
            onClick={() => onTranslateCaptions(translateTarget)}
            className="h-8 px-2 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-md flex items-center gap-1 whitespace-nowrap disabled:opacity-40 disabled:pointer-events-none cursor-pointer"
          >
            {isTranslating ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Languages className="w-3.5 h-3.5" />
            )}
            Translate
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          {detectedFillers.length > 0 && (
            <button
              type="button"
              onClick={handleOpenFillerReview}
              className={`h-8 px-2 text-xs font-medium rounded-md border flex items-center gap-1 whitespace-nowrap transition-colors cursor-pointer ${
                showFillerReview
                  ? "bg-amber-500/20 border-amber-500 text-amber-200"
                  : "bg-slate-900 border-slate-700 text-amber-300 hover:border-amber-500/50"
              }`}
            >
              <Sparkles className="w-3 h-3" />
              Fillers ({detectedFillers.length})
            </button>
          )}
          <button
            type="button"
            disabled={!hasVideo}
            onClick={onAddCueAtPlayhead}
            className="h-8 px-2.5 text-xs font-medium text-amber-300 hover:text-amber-200 hover:bg-amber-500/10 rounded-md flex items-center gap-1 whitespace-nowrap disabled:opacity-40 disabled:pointer-events-none cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Cue
          </button>
        </div>
      </div>

      {/* Manual-Approval Filler Word Review Drawer */}
      {showFillerReview && detectedFillers.length > 0 && (
        <div className="p-3.5 border-b border-slate-800 bg-slate-900/75 space-y-2.5 shrink-0 max-h-56 overflow-y-auto">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-amber-300">
              Review Filler Words ({detectedFillers.length})
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={selectedFillerKeys.size === 0}
                onClick={() => {
                  const approved = detectedFillers.filter((m) =>
                    selectedFillerKeys.has(m.key)
                  );
                  onRemoveFillers(approved);
                  setShowFillerReview(false);
                }}
                className="px-2.5 py-1 text-[11px] font-semibold bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-md disabled:opacity-40 cursor-pointer"
              >
                Remove Approved ({selectedFillerKeys.size})
              </button>
              <button
                type="button"
                onClick={() => setShowFillerReview(false)}
                aria-label="Close filler review"
                className="p-1 text-slate-400 hover:text-slate-100 rounded cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            {detectedFillers.map((match) => {
              const checked = selectedFillerKeys.has(match.key);
              return (
                <div
                  key={match.key}
                  className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md bg-slate-950/70 border border-slate-800/80 text-xs"
                >
                  <label className="flex items-center gap-2 min-w-0 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleFillerSelection(match.key)}
                      className="rounded border-slate-600 bg-slate-900 text-amber-500"
                    />
                    <span className="font-mono text-[10px] tabular-nums text-slate-500 shrink-0">
                      {formatTimestamp(match.startSeconds)}
                    </span>
                    <span className="font-semibold text-amber-300 shrink-0">
                      &ldquo;{match.phrase}&rdquo;
                    </span>
                    <span className="text-slate-400 truncate text-[11px]">
                      {match.context}
                    </span>
                  </label>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      title="Remove this filler"
                      onClick={() => onRemoveFillers([match])}
                      className="p-1 text-amber-400 hover:bg-slate-800 rounded cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Keep word"
                      onClick={() =>
                        setIgnoredFillerKeys((prev) =>
                          new Set(prev).add(match.key)
                        )
                      }
                      className="p-1 text-slate-500 hover:text-slate-200 hover:bg-slate-800 rounded cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Caption Cue List */}
      <div className="flex-1 overflow-y-auto divide-y divide-slate-800/70">
        {cues.length === 0 ? (
          <div className="p-8 text-center flex flex-col items-center justify-center h-full">
            <p className="text-sm font-medium text-slate-300 mb-1">
              No captions yet
            </p>
            <p className="text-xs text-slate-500 max-w-xs leading-relaxed mb-4">
              {hasVideo
                ? "Click Auto-Caption Video above to transcribe your video automatically, or add manual subtitle cues."
                : "Upload a video or load the sample clip to start adding captions."}
            </p>
            {hasVideo && (
              <button
                type="button"
                onClick={onAddCueAtPlayhead}
                className="px-3.5 py-2 text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-100 rounded-lg border border-slate-700 cursor-pointer"
              >
                Add First Manual Cue
              </button>
            )}
          </div>
        ) : (
          cues.map((cue, index) => {
            const isActive =
              cue.id === selectedCueId ||
              (currentTime >= cue.startSeconds && currentTime <= cue.endSeconds);
            const isWordsExpanded = expandedWordCueId === cue.id;
            const timedWords = isWordsExpanded ? getCueTimedWords(cue) : [];

            return (
              <div
                key={cue.id}
                className={`p-3.5 transition-colors ${
                  isActive ? "bg-amber-500/8" : "hover:bg-slate-900/40"
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-2">
                  <div className="flex items-center gap-1.5 font-mono text-[11px] tabular-nums">
                    <span className="text-slate-500 mr-1">
                      {String(index + 1).padStart(2, "0")}
                    </span>
                    <input
                      type="text"
                      aria-label="Start time"
                      defaultValue={formatTimestamp(cue.startSeconds)}
                      key={`${cue.id}-start-${cue.startSeconds}`}
                      onBlur={(e) => {
                        const parsed = parseTimestampInput(
                          e.target.value,
                          cue.startSeconds
                        );
                        onUpdateCue(cue.id, {
                          startSeconds: Number(parsed.toFixed(2)),
                          endSeconds: Math.max(
                            cue.endSeconds,
                            Number((parsed + 0.3).toFixed(2))
                          ),
                        });
                      }}
                      className="w-16 px-1.5 py-1 bg-slate-900 border border-slate-800 rounded text-slate-200 text-center focus:outline-none focus:border-amber-500"
                    />
                    <span className="text-slate-600">–</span>
                    <input
                      type="text"
                      aria-label="End time"
                      defaultValue={formatTimestamp(cue.endSeconds)}
                      key={`${cue.id}-end-${cue.endSeconds}`}
                      onBlur={(e) => {
                        const parsed = parseTimestampInput(
                          e.target.value,
                          cue.endSeconds
                        );
                        onUpdateCue(cue.id, {
                          endSeconds: Math.max(
                            Number((cue.startSeconds + 0.3).toFixed(2)),
                            Number(parsed.toFixed(2))
                          ),
                        });
                      }}
                      className="w-16 px-1.5 py-1 bg-slate-900 border border-slate-800 rounded text-slate-200 text-center focus:outline-none focus:border-amber-500"
                    />
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      title="Edit individual words & timestamps"
                      onClick={() =>
                        setExpandedWordCueId(isWordsExpanded ? null : cue.id)
                      }
                      className={`px-1.5 py-1 text-[11px] rounded flex items-center gap-1 transition-colors cursor-pointer ${
                        isWordsExpanded
                          ? "bg-amber-500/20 text-amber-300"
                          : "text-slate-400 hover:text-slate-200 hover:bg-slate-800"
                      }`}
                    >
                      <SlidersHorizontal className="w-3 h-3" />
                      Words
                    </button>
                    <button
                      type="button"
                      title="Jump to cue"
                      onClick={() => onSeekToCue(cue)}
                      className="p-1.5 text-slate-400 hover:text-amber-400 rounded hover:bg-slate-800 transition-colors cursor-pointer"
                    >
                      <Play className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Split cue"
                      onClick={() => onSplitCue(cue.id)}
                      className="p-1.5 text-slate-400 hover:text-slate-200 rounded hover:bg-slate-800 transition-colors cursor-pointer"
                    >
                      <Scissors className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Delete cue"
                      onClick={() => onDeleteCue(cue.id)}
                      className="p-1.5 text-slate-400 hover:text-red-400 rounded hover:bg-slate-800 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Speaker label input (always editable) */}
                <div className="flex items-center gap-1.5 mb-1.5">
                  <User className="w-3 h-3 text-slate-500 shrink-0" />
                  <input
                    type="text"
                    value={cue.speaker || ""}
                    placeholder="Speaker (optional, e.g. Gurudev)"
                    onChange={(e) =>
                      onUpdateCue(cue.id, { speaker: e.target.value })
                    }
                    className="w-full px-2 py-1 text-xs bg-slate-900/50 border border-slate-800/80 rounded text-amber-300 placeholder:text-slate-600 focus:outline-none focus:border-amber-500"
                  />
                </div>

                <textarea
                  rows={2}
                  value={cue.text}
                  onChange={(e) => onUpdateCue(cue.id, { text: e.target.value })}
                  className="w-full px-2.5 py-1.5 text-sm bg-slate-900/80 border border-slate-800 rounded-lg text-slate-100 leading-snug resize-none focus:outline-none focus:border-amber-500"
                />

                {/* Individual Word & Timestamp Editor */}
                {isWordsExpanded && (
                  <div className="mt-2.5 pt-2.5 border-t border-slate-800/70 space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] text-slate-400 mb-1">
                      <span>Word Timing &amp; Keyword Emphasis</span>
                      <span>Start · End (s)</span>
                    </div>
                    {timedWords.map((w, wIdx) => (
                      <div
                        key={`${cue.id}-w-${wIdx}`}
                        className="flex items-center gap-1.5 text-xs"
                      >
                        <input
                          type="text"
                          value={w.word}
                          onChange={(e) =>
                            handleWordEdit(cue, wIdx, { word: e.target.value })
                          }
                          aria-label={`Word ${wIdx + 1}`}
                          className="flex-1 min-w-0 px-2 py-1 bg-slate-950 border border-slate-800 rounded text-slate-100 focus:outline-none focus:border-amber-500"
                        />
                        <button
                          type="button"
                          title="Toggle keyword yellow highlight"
                          onClick={() =>
                            handleWordEdit(cue, wIdx, {
                              isImportant: !w.isImportant,
                            })
                          }
                          className={`px-1.5 py-1 text-[10px] font-semibold rounded border cursor-pointer ${
                            w.isImportant
                              ? "bg-amber-500/20 border-amber-500 text-amber-300"
                              : "bg-slate-900 border-slate-800 text-slate-500 hover:text-slate-300"
                          }`}
                        >
                          Key
                        </button>
                        <input
                          type="number"
                          step={0.05}
                          min={cue.startSeconds}
                          max={cue.endSeconds}
                          value={Number(w.startSeconds.toFixed(2))}
                          onChange={(e) => {
                            const val = Math.max(
                              cue.startSeconds,
                              Math.min(w.endSeconds - 0.05, Number(e.target.value))
                            );
                            if (Number.isFinite(val)) {
                              handleWordEdit(cue, wIdx, { startSeconds: val });
                            }
                          }}
                          aria-label="Word start seconds"
                          className="w-14 px-1 py-1 font-mono text-[11px] tabular-nums bg-slate-950 border border-slate-800 rounded text-slate-300 text-center"
                        />
                        <input
                          type="number"
                          step={0.05}
                          min={cue.startSeconds}
                          max={cue.endSeconds}
                          value={Number(w.endSeconds.toFixed(2))}
                          onChange={(e) => {
                            const val = Math.min(
                              cue.endSeconds,
                              Math.max(w.startSeconds + 0.05, Number(e.target.value))
                            );
                            if (Number.isFinite(val)) {
                              handleWordEdit(cue, wIdx, { endSeconds: val });
                            }
                          }}
                          aria-label="Word end seconds"
                          className="w-14 px-1 py-1 font-mono text-[11px] tabular-nums bg-slate-950 border border-slate-800 rounded text-slate-300 text-center"
                        />
                        <button
                          type="button"
                          disabled={timedWords.length <= 1}
                          onClick={() => handleDeleteWord(cue, wIdx)}
                          title="Delete word"
                          className="p-1 text-slate-500 hover:text-red-400 disabled:opacity-25 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
