import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Captions, Palette, Layers, X, Loader2, Download } from "lucide-react";
import { TopBar } from "./components/TopBar";
import { VideoStage } from "./components/VideoStage";
import { CaptionsPanel } from "./components/CaptionsPanel";
import { StylePanel } from "./components/StylePanel";
import { LayersPanel } from "./components/LayersPanel";
import type {
  CaptionCue,
  CaptionStyle,
  CaptionWordTiming,
  ExportAspectMode,
  ExportFps,
  ExportQuality,
  ExportSettings,
  FillerWordMatch,
  StudioTab,
  SvgOverlayConfig,
  UploadProgressState,
  VideoMetadata,
} from "./types/studio";
import {
  CAPTION_STYLE_PRESETS,
  buildSrtContent,
  buildVttContent,
  removeFillerMatchesFromCues,
  stripSquareBrackets,
} from "./utils/subtitles";
import { sanitizeSvg } from "./utils/svgLayers";
import {
  createSampleDemoVideo,
  exportBurnedInVideo,
} from "./utils/videoExporter";
import { extractAudioWaveform } from "./utils/waveform";
import { ApiResponseError, parseApiJsonResponse } from "./utils/api";
import {
  DIRECT_UPLOAD_THRESHOLD_BYTES,
  UploadInterruptedError,
  clearSavedUploadId,
  uploadVideoResumably,
  validateVideoFile,
} from "./utils/resumableUpload";

const IDLE_UPLOAD_PROGRESS: UploadProgressState = {
  phase: "idle",
  percent: 0,
  uploadedBytes: 0,
  totalBytes: 0,
  stageLabel: "",
  canResume: false,
};

const STYLE_STORAGE_KEY = "frametype_caption_style_v1";
const AUTOSAVE_STORAGE_KEY = "frametype_studio_autosave_v1";

const DEFAULT_STYLE: CaptionStyle = {
  presetId: CAPTION_STYLE_PRESETS[0].id,
  speakerColors: {},
  ...CAPTION_STYLE_PRESETS[0].style,
};

function loadSavedStyle(): CaptionStyle {
  try {
    const raw = localStorage.getItem(STYLE_STORAGE_KEY);
    if (!raw) return DEFAULT_STYLE;
    const parsed = JSON.parse(raw) as Partial<CaptionStyle>;
    return {
      ...DEFAULT_STYLE,
      ...parsed,
      speakerColors: parsed.speakerColors ?? {},
    };
  } catch {
    return DEFAULT_STYLE;
  }
}

interface AutosavedDraft {
  cues: CaptionCue[];
  detectedLanguage: string | null;
  videoSummary: string | null;
  sanitizedSvg: string;
  overlayConfig: SvgOverlayConfig;
  savedAt: string;
}

function loadAutosavedDraft(): AutosavedDraft | null {
  try {
    const raw = localStorage.getItem(AUTOSAVE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AutosavedDraft>;
    if (!Array.isArray(parsed.cues)) return null;
    return {
      cues: parsed.cues,
      detectedLanguage: parsed.detectedLanguage ?? null,
      videoSummary: parsed.videoSummary ?? null,
      sanitizedSvg: parsed.sanitizedSvg ? sanitizeSvg(parsed.sanitizedSvg) : "",
      overlayConfig: parsed.overlayConfig ?? {
        enabled: false,
        anchor: "bottom-left",
        scalePct: 36,
        opacity: 0.95,
      },
      savedAt: parsed.savedAt ?? "",
    };
  } catch {
    return null;
  }
}

export default function App() {
  const initialDraft = useMemo(() => loadAutosavedDraft(), []);

  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [videoMeta, setVideoMeta] = useState<VideoMetadata | null>(null);
  const [waveformPeaks, setWaveformPeaks] = useState<number[]>([]);

  const [currentTime, setCurrentTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);

  const [cues, setCues] = useState<CaptionCue[]>(initialDraft?.cues ?? []);
  const [undoStack, setUndoStack] = useState<CaptionCue[][]>([]);
  const [redoStack, setRedoStack] = useState<CaptionCue[][]>([]);
  const [selectedCueId, setSelectedCueId] = useState<string | null>(
    initialDraft?.cues?.[0]?.id ?? null
  );
  const [detectedLanguage, setDetectedLanguage] = useState<string | null>(
    initialDraft?.detectedLanguage ?? null
  );
  const [videoSummary, setVideoSummary] = useState<string | null>(
    initialDraft?.videoSummary ?? null
  );
  const [autosavedAt, setAutosavedAt] = useState<string | null>(
    initialDraft?.savedAt || null
  );

  const [captionStyle, setCaptionStyle] = useState<CaptionStyle>(loadSavedStyle);
  const [activeTab, setActiveTab] = useState<StudioTab>("captions");

  const [isGeneratingCaptions, setIsGeneratingCaptions] = useState(false);
  const [uploadProgress, setUploadProgress] =
    useState<UploadProgressState>(IDLE_UPLOAD_PROGRESS);
  const [isTranslating, setIsTranslating] = useState(false);
  const [captionError, setCaptionError] = useState<string | null>(null);

  const [sanitizedSvg, setSanitizedSvg] = useState(
    initialDraft?.sanitizedSvg ?? ""
  );
  const [overlayConfig, setOverlayConfig] = useState<SvgOverlayConfig>(
    initialDraft?.overlayConfig ?? {
      enabled: false,
      anchor: "bottom-left",
      scalePct: 36,
      opacity: 0.95,
    }
  );
  const [isGeneratingSvg, setIsGeneratingSvg] = useState(false);
  const [svgError, setSvgError] = useState<string | null>(null);

  const [isLoadingSample, setIsLoadingSample] = useState(false);
  const [previewAspectMode, setPreviewAspectMode] =
    useState<ExportAspectMode>("original");

  const [showExportDialog, setShowExportDialog] = useState(false);
  const [exportSettings, setExportSettings] = useState<ExportSettings>({
    aspectMode: "shorts-9-16",
    quality: "high",
    fps: 30,
  });
  const [isExporting, setIsExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState(0);
  const [exportError, setExportError] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hiddenFileInputRef = useRef<HTMLInputElement | null>(null);
  const exportAbortRef = useRef<AbortController | null>(null);
  const uploadAbortRef = useRef<AbortController | null>(null);
  const lastCaptionOptsRef = useRef<{
    language: string;
    pacing: string;
    includeSpeakers: boolean;
  }>({
    language: "Original (Auto-detect)",
    pacing: "balanced",
    includeSpeakers: true,
  });
  const cuesRef = useRef<CaptionCue[]>(cues);
  cuesRef.current = cues;

  // Remember user's selected caption style
  useEffect(() => {
    try {
      localStorage.setItem(STYLE_STORAGE_KEY, JSON.stringify(captionStyle));
    } catch {
      // ignore storage quota errors
    }
  }, [captionStyle]);

  // Autosave editing progress (cues, metadata, SVG overlay)
  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const nowLabel = new Date().toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
        });
        const payload: AutosavedDraft = {
          cues,
          detectedLanguage,
          videoSummary,
          sanitizedSvg,
          overlayConfig,
          savedAt: nowLabel,
        };
        localStorage.setItem(AUTOSAVE_STORAGE_KEY, JSON.stringify(payload));
        if (cues.length > 0 || sanitizedSvg) {
          setAutosavedAt(nowLabel);
        }
      } catch {
        // ignore storage quota errors
      }
    }, 350);

    return () => window.clearTimeout(timer);
  }, [cues, detectedLanguage, videoSummary, sanitizedSvg, overlayConfig]);

  useEffect(() => {
    return () => {
      if (videoUrl) {
        URL.revokeObjectURL(videoUrl);
      }
    };
  }, [videoUrl]);

  const allSpeakers = useMemo(() => {
    const set = new Set<string>();
    cues.forEach((c) => {
      if (c.speaker && c.speaker.trim()) {
        set.add(c.speaker.trim());
      }
    });
    return Array.from(set);
  }, [cues]);

  const commitCues = useCallback(
    (updater: CaptionCue[] | ((prev: CaptionCue[]) => CaptionCue[])) => {
      setCues((prev) => {
        const next =
          typeof updater === "function" ? updater(prev) : updater;
        setUndoStack((u) => [...u.slice(-39), prev]);
        setRedoStack([]);
        return next;
      });
    },
    []
  );

  const handleUndo = useCallback(() => {
    setUndoStack((u) => {
      if (u.length === 0) return u;
      const previous = u[u.length - 1];
      setRedoStack((r) => [...r, cuesRef.current]);
      setCues(previous);
      return u.slice(0, -1);
    });
  }, []);

  const handleRedo = useCallback(() => {
    setRedoStack((r) => {
      if (r.length === 0) return r;
      const restored = r[r.length - 1];
      setUndoStack((u) => [...u, cuesRef.current]);
      setCues(restored);
      return r.slice(0, -1);
    });
  }, []);

  // Keyboard shortcuts for Undo/Redo outside text inputs
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT")
      ) {
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleUndo, handleRedo]);

  const handleFileSelected = (
    file: File,
    initialCues: CaptionCue[] = [],
    autoCaption = true
  ) => {
    const validationErr = validateVideoFile(file);
    if (validationErr) {
      setCaptionError(validationErr);
      setActiveTab("captions");
      return;
    }

    uploadAbortRef.current?.abort();
    setUploadProgress(IDLE_UPLOAD_PROGRESS);

    if (videoUrl) {
      URL.revokeObjectURL(videoUrl);
    }
    const nextUrl = URL.createObjectURL(file);
    setVideoFile(file);
    setVideoUrl(nextUrl);
    setVideoMeta({
      name: file.name,
      sizeBytes: file.size,
      mimeType: file.type || "video/mp4",
      durationSeconds: 0,
      width: 1280,
      height: 720,
    });
    setWaveformPeaks([]);

    // Avoid loading large (> 50 MB) video files into browser memory; server ffmpeg computes waveform for large uploads
    if (file.size <= 50 * 1024 * 1024) {
      void extractAudioWaveform(file, 160).then((peaks) => {
        setWaveformPeaks(peaks);
      });
    }

    setCurrentTime(0);
    setIsPlaying(false);
    setUndoStack([]);
    setRedoStack([]);
    setCues(initialCues);
    setSelectedCueId(initialCues[0]?.id ?? null);
    setDetectedLanguage(null);
    setVideoSummary(null);
    setCaptionError(null);
    setExportError(null);

    if (autoCaption && initialCues.length === 0) {
      setActiveTab("captions");
      void handleGenerateCaptions(
        {
          language: "Original (Auto-detect)",
          pacing: "balanced",
          includeSpeakers: true,
        },
        file
      );
    }
  };

  const handleLoadSample = async () => {
    if (isLoadingSample) return;
    setIsLoadingSample(true);
    try {
      const { file, defaultCues } = await createSampleDemoVideo();
      handleFileSelected(file, defaultCues, false);
    } catch (err) {
      setCaptionError(
        err instanceof Error ? err.message : "Could not prepare sample clip."
      );
    } finally {
      setIsLoadingSample(false);
    }
  };

  const handleLoadedMetadata = (meta: {
    duration: number;
    width: number;
    height: number;
  }) => {
    setVideoMeta((prev) =>
      prev
        ? {
            ...prev,
            durationSeconds: meta.duration,
            width: meta.width,
            height: meta.height,
          }
        : null
    );
  };

  const handleTogglePlay = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      v.play().catch(() => {});
    } else {
      v.pause();
    }
  };

  const handleSeek = (time: number) => {
    const v = videoRef.current;
    if (!v) return;
    v.currentTime = Math.max(0, Math.min(v.duration || 0, time));
    setCurrentTime(v.currentTime);
  };

  const handleToggleMute = () => {
    const v = videoRef.current;
    if (!v) return;
    v.muted = !v.muted;
    setIsMuted(v.muted);
  };

  const handlePauseUpload = () => {
    uploadAbortRef.current?.abort();
  };

  const handleResumeUpload = () => {
    if (!videoFile || isGeneratingCaptions) return;
    void handleGenerateCaptions(lastCaptionOptsRef.current, videoFile);
  };

  const handleGenerateCaptions = async (
    opts: {
      language: string;
      pacing: string;
      includeSpeakers: boolean;
    },
    overrideFile?: File
  ) => {
    const targetFile = overrideFile ?? videoFile;
    if (!targetFile) return;

    const validationErr = validateVideoFile(targetFile);
    if (validationErr) {
      setCaptionError(validationErr);
      return;
    }

    lastCaptionOptsRef.current = opts;
    uploadAbortRef.current?.abort();
    const controller = new AbortController();
    uploadAbortRef.current = controller;

    setIsGeneratingCaptions(true);
    setCaptionError(null);

    try {
      // Fast direct upload for small clips <= 10 MB; chunked resumable upload + async job polling for > 10 MB up to 1 GB
      if (targetFile.size <= DIRECT_UPLOAD_THRESHOLD_BYTES) {
        setUploadProgress({
          phase: "processing",
          percent: 35,
          uploadedBytes: targetFile.size,
          totalBytes: targetFile.size,
          stageLabel: "Transcribing video...",
          canResume: false,
        });

        const sendDirect = async () => {
          const formData = new FormData();
          formData.append("video", targetFile);
          formData.append("language", opts.language);
          formData.append("pacing", opts.pacing);
          formData.append("includeSpeakers", String(opts.includeSpeakers));
          if (!overrideFile && videoMeta?.durationSeconds) {
            formData.append("durationSeconds", String(videoMeta.durationSeconds));
          }

          const response = await fetch("/api/captions/generate", {
            method: "POST",
            body: formData,
            signal: controller.signal,
          });

          return await parseApiJsonResponse<{
            detectedLanguage?: string;
            summary?: string;
            captions?: CaptionCue[];
          }>(response);
        };

        let data;
        try {
          data = await sendDirect();
        } catch (firstErr) {
          if (firstErr instanceof ApiResponseError && firstErr.isTransient) {
            await new Promise((r) => setTimeout(r, 1500));
            data = await sendDirect();
          } else {
            throw firstErr;
          }
        }

        const nextCues = Array.isArray(data.captions) ? data.captions : [];
        commitCues(nextCues);
        setDetectedLanguage(data.detectedLanguage || null);
        setVideoSummary(data.summary || null);
        if (nextCues[0]?.id) {
          setSelectedCueId(nextCues[0].id);
        }
        setUploadProgress(IDLE_UPLOAD_PROGRESS);
        return;
      }

      // Resumable chunked upload path for large videos (10 MB – 1 GB)
      setUploadProgress({
        phase: "uploading",
        percent: 0,
        uploadedBytes: 0,
        totalBytes: targetFile.size,
        stageLabel: "Initializing resumable upload...",
        canResume: false,
      });

      const { uploadId } = await uploadVideoResumably(targetFile, {
        signal: controller.signal,
        onProgress: (info) => {
          setUploadProgress({
            phase: "uploading",
            percent: info.percent,
            uploadedBytes: info.uploadedBytes,
            totalBytes: info.totalBytes,
            stageLabel: info.stageLabel,
            canResume: false,
          });
        },
      });

      clearSavedUploadId(targetFile);

      setUploadProgress({
        phase: "processing",
        percent: 100,
        uploadedBytes: targetFile.size,
        totalBytes: targetFile.size,
        stageLabel: "Starting audio extraction & transcription...",
        canResume: false,
      });

      const startJobRes = await fetch("/api/captions/from-upload", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          uploadId,
          language: opts.language,
          pacing: opts.pacing,
          includeSpeakers: opts.includeSpeakers,
          durationSeconds:
            !overrideFile && videoMeta?.durationSeconds
              ? videoMeta.durationSeconds
              : undefined,
        }),
        signal: controller.signal,
      });

      const started = await parseApiJsonResponse<{ jobId: string }>(startJobRes);

      // Poll async job status until completed or failed (eliminates 300s proxy HTTP timeout)
      while (!controller.signal.aborted) {
        await new Promise((r) => setTimeout(r, 1500));
        const pollRes = await fetch(`/api/captions/jobs/${started.jobId}`, {
          signal: controller.signal,
        });
        const job = await parseApiJsonResponse<{
          status: "queued" | "processing" | "completed" | "failed";
          progressPct: number;
          stage: string;
          detectedLanguage?: string;
          summary?: string;
          captions?: CaptionCue[];
          waveformPeaks?: number[];
          error?: string;
        }>(pollRes);

        if (job.waveformPeaks && job.waveformPeaks.length > 0) {
          setWaveformPeaks(job.waveformPeaks);
        }

        if (job.status === "completed") {
          const nextCues = Array.isArray(job.captions) ? job.captions : [];
          commitCues(nextCues);
          setDetectedLanguage(job.detectedLanguage || null);
          setVideoSummary(job.summary || null);
          if (nextCues[0]?.id) {
            setSelectedCueId(nextCues[0].id);
          }
          setUploadProgress(IDLE_UPLOAD_PROGRESS);
          return;
        }

        if (job.status === "failed") {
          throw new Error(job.error || "Video transcription failed.");
        }

        setUploadProgress({
          phase: "processing",
          percent: Math.max(5, Math.min(99, job.progressPct || 15)),
          uploadedBytes: targetFile.size,
          totalBytes: targetFile.size,
          stageLabel: job.stage || "Processing video...",
          canResume: false,
        });
      }
    } catch (err) {
      if (err instanceof UploadInterruptedError) {
        setUploadProgress({
          phase: err.isPaused ? "paused" : "error",
          percent: Math.round((err.uploadedBytes / targetFile.size) * 100),
          uploadedBytes: err.uploadedBytes,
          totalBytes: targetFile.size,
          stageLabel: err.isPaused ? "Upload paused" : "Upload interrupted",
          canResume: err.canResume,
        });
        setCaptionError(err.message);
      } else {
        setUploadProgress(IDLE_UPLOAD_PROGRESS);
        setCaptionError(
          err instanceof Error ? err.message : "Failed to transcribe video."
        );
      }
    } finally {
      uploadAbortRef.current = null;
      setIsGeneratingCaptions(false);
    }
  };

  const handleTranslateCaptions = async (targetLanguage: string) => {
    if (cues.length === 0) return;
    setIsTranslating(true);
    setCaptionError(null);

    try {
      const response = await fetch("/api/captions/translate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ captions: cues, targetLanguage }),
      });

      const data = await parseApiJsonResponse<{ captions?: CaptionCue[] }>(
        response
      );

      if (Array.isArray(data.captions)) {
        commitCues(
          data.captions.map((c: CaptionCue) => ({
            ...c,
            keywords: undefined,
            words: undefined,
          }))
        );
      }
    } catch (err) {
      setCaptionError(
        err instanceof Error ? err.message : "Translation failed."
      );
    } finally {
      setIsTranslating(false);
    }
  };

  const remapWordsToSpan = (
    words: CaptionWordTiming[] | undefined,
    oldStart: number,
    oldEnd: number,
    newStart: number,
    newEnd: number
  ): CaptionWordTiming[] | undefined => {
    if (!words || words.length === 0) return words;
    const oldDur = Math.max(0.1, oldEnd - oldStart);
    const newDur = Math.max(0.1, newEnd - newStart);
    return words.map((w) => {
      const rStart = Math.max(0, Math.min(1, (w.startSeconds - oldStart) / oldDur));
      const rEnd = Math.max(rStart + 0.02, Math.min(1, (w.endSeconds - oldStart) / oldDur));
      return {
        ...w,
        startSeconds: Number((newStart + rStart * newDur).toFixed(3)),
        endSeconds: Number((newStart + rEnd * newDur).toFixed(3)),
      };
    });
  };

  const handleUpdateCue = (id: string, patch: Partial<CaptionCue>) => {
    commitCues((prev) =>
      prev
        .map((c) => {
          if (c.id !== id) return c;
          const next = { ...c, ...patch };
          if (patch.text !== undefined) {
            next.text = stripSquareBrackets(patch.text);
            next.keywords = undefined;
            next.words = undefined;
          } else if (
            c.words &&
            (patch.startSeconds !== undefined || patch.endSeconds !== undefined)
          ) {
            next.words = remapWordsToSpan(
              c.words,
              c.startSeconds,
              c.endSeconds,
              next.startSeconds,
              next.endSeconds
            );
          }
          return next;
        })
        .sort((a, b) => a.startSeconds - b.startSeconds)
    );
  };

  const handleUpdateCueWords = (id: string, words: CaptionWordTiming[]) => {
    commitCues((prev) =>
      prev.map((c) => {
        if (c.id !== id) return c;
        const cleanWords = words
          .map((w) => ({ ...w, word: stripSquareBrackets(w.word).trim() }))
          .filter((w) => w.word.length > 0);
        const joined = cleanWords.map((w) => w.word).join(" ");
        return {
          ...c,
          text: joined || c.text,
          words: cleanWords,
          keywords: undefined,
        };
      })
    );
  };

  const handleTimelineDragStart = useCallback(() => {
    setUndoStack((u) => [...u.slice(-39), cuesRef.current]);
    setRedoStack([]);
  }, []);

  const handleTimelineCueChange = useCallback(
    (id: string, startSeconds: number, endSeconds: number) => {
      setCues((prev) =>
        prev
          .map((c) => {
            if (c.id !== id) return c;
            return {
              ...c,
              startSeconds,
              endSeconds,
              words: remapWordsToSpan(
                c.words,
                c.startSeconds,
                c.endSeconds,
                startSeconds,
                endSeconds
              ),
            };
          })
          .sort((a, b) => a.startSeconds - b.startSeconds)
      );
    },
    []
  );

  const handleDeleteCue = (id: string) => {
    commitCues((prev) => prev.filter((c) => c.id !== id));
    if (selectedCueId === id) setSelectedCueId(null);
  };

  const handleSplitCue = (id: string) => {
    commitCues((prev) => {
      const idx = prev.findIndex((c) => c.id === id);
      if (idx === -1) return prev;
      const cue = prev[idx];
      const mid = Number(((cue.startSeconds + cue.endSeconds) / 2).toFixed(2));
      if (mid - cue.startSeconds < 0.25) return prev;

      const words = cue.text.trim().split(/\s+/);
      const half = Math.max(1, Math.ceil(words.length / 2));
      const firstText = words.slice(0, half).join(" ");
      const secondText = words.slice(half).join(" ") || cue.text;

      const next = [...prev];
      next.splice(
        idx,
        1,
        {
          ...cue,
          endSeconds: mid,
          text: firstText,
          words: undefined,
          keywords: undefined,
        },
        {
          id: `cue-${Date.now()}`,
          startSeconds: mid,
          endSeconds: cue.endSeconds,
          text: secondText,
          speaker: cue.speaker,
        }
      );
      return next;
    });
  };

  const handleAddCueAtPlayhead = () => {
    const start = Number(currentTime.toFixed(2));
    const maxEnd = videoMeta?.durationSeconds || start + 2.5;
    const end = Number(Math.min(maxEnd, start + 2.5).toFixed(2));
    const newCue: CaptionCue = {
      id: `cue-${Date.now()}`,
      startSeconds: start,
      endSeconds: Math.max(start + 0.5, end),
      text: "New caption line",
      speaker: "",
    };
    commitCues((prev) =>
      [...prev, newCue].sort((a, b) => a.startSeconds - b.startSeconds)
    );
    setSelectedCueId(newCue.id);
  };

  const handleRemoveFillers = (matches: FillerWordMatch[]) => {
    if (matches.length === 0) return;
    commitCues((prev) => removeFillerMatchesFromCues(prev, matches));
  };

  const handleApplyPreset = (presetId: string) => {
    const preset = CAPTION_STYLE_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setCaptionStyle((prev) => ({
      ...prev,
      presetId: preset.id,
      ...preset.style,
    }));
  };

  const handleGenerateSvg = async (prompt: string, aspectRatio: string) => {
    setIsGeneratingSvg(true);
    setSvgError(null);
    try {
      const response = await fetch("/api/layers/generate-svg", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt, aspectRatio }),
      });

      const data = await parseApiJsonResponse<{ svg?: string }>(response);

      const cleanSvg = sanitizeSvg(data.svg || "");
      if (!cleanSvg.includes("<svg")) {
        throw new Error("Returned graphic did not contain valid SVG markup.");
      }

      setSanitizedSvg(cleanSvg);
      setOverlayConfig((prev) => ({ ...prev, enabled: true }));
    } catch (err) {
      setSvgError(
        err instanceof Error ? err.message : "Could not generate SVG layers."
      );
    } finally {
      setIsGeneratingSvg(false);
    }
  };

  const handleDownloadSubtitles = (format: "srt" | "vtt") => {
    if (cues.length === 0) return;
    const content =
      format === "srt"
        ? buildSrtContent(cues, captionStyle.showSpeaker)
        : buildVttContent(cues, captionStyle.showSpeaker);
    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const baseName = (videoMeta?.name || "video").replace(/\.[^/.]+$/, "");
    const a = document.createElement("a");
    a.href = url;
    a.download = `${baseName}.${format}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleOpenExport = () => {
    if (!videoUrl) return;
    setExportError(null);
    setExportSettings((prev) => ({
      ...prev,
      aspectMode: previewAspectMode,
    }));
    setShowExportDialog(true);
  };

  const handleStartExport = async () => {
    if (!videoUrl || isExporting) return;
    setShowExportDialog(false);
    if (videoRef.current && !videoRef.current.paused) {
      videoRef.current.pause();
    }

    const controller = new AbortController();
    exportAbortRef.current = controller;
    setIsExporting(true);
    setExportProgress(0);
    setExportError(null);

    try {
      const { blob, extension } = await exportBurnedInVideo({
        videoUrl,
        cues,
        style: captionStyle,
        allSpeakers,
        svgString: sanitizedSvg,
        overlayConfig,
        exportSettings,
        onProgress: setExportProgress,
        signal: controller.signal,
      });

      const url = URL.createObjectURL(blob);
      const baseName = (videoMeta?.name || "video").replace(/\.[^/.]+$/, "");
      const suffix =
        exportSettings.aspectMode === "shorts-9-16" ? "shorts-1080x1920" : "captioned";
      const a = document.createElement("a");
      a.href = url;
      a.download = `${baseName}-${suffix}.${extension}`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      if (err instanceof Error && err.message === "Export cancelled.") {
        return;
      }
      setExportError(
        err instanceof Error ? err.message : "Video export failed."
      );
    } finally {
      exportAbortRef.current = null;
      setIsExporting(false);
    }
  };

  return (
    <div className="min-h-screen lg:h-screen flex flex-col bg-[#070B14] text-slate-100 overflow-x-hidden">
      <input
        ref={hiddenFileInputRef}
        type="file"
        accept="video/*,video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov,.MP4,.WEBM,.MOV"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleFileSelected(f);
          e.currentTarget.value = "";
        }}
      />

      <TopBar
        hasVideo={Boolean(videoUrl)}
        hasCaptions={cues.length > 0}
        isExporting={isExporting}
        onTriggerUpload={() => hiddenFileInputRef.current?.click()}
        onLoadSample={handleLoadSample}
        onDownloadSrt={() => handleDownloadSubtitles("srt")}
        onDownloadVtt={() => handleDownloadSubtitles("vtt")}
        onOpenExport={handleOpenExport}
      />

      {/* Main Workspace Split */}
      <main className="flex-1 flex flex-col lg:flex-row min-h-0">
        {/* Left/Center: Video Monitor, Waveform & Timeline */}
        <section className="flex-1 flex flex-col min-w-0 min-h-0">
          <VideoStage
            videoUrl={videoUrl}
            videoMeta={videoMeta}
            videoRef={videoRef}
            currentTime={currentTime}
            isPlaying={isPlaying}
            isMuted={isMuted}
            cues={cues}
            allSpeakers={allSpeakers}
            waveformPeaks={waveformPeaks}
            previewAspectMode={previewAspectMode}
            activeCueId={selectedCueId}
            captionStyle={captionStyle}
            sanitizedSvg={sanitizedSvg}
            overlayConfig={overlayConfig}
            isLoadingSample={isLoadingSample}
            isGeneratingCaptions={isGeneratingCaptions}
            uploadProgress={uploadProgress}
            validationError={captionError}
            onPreviewAspectChange={setPreviewAspectMode}
            onFileSelected={(file) => handleFileSelected(file)}
            onLoadSample={handleLoadSample}
            onQuickAutoCaption={() =>
              handleGenerateCaptions({
                language: "Original (Auto-detect)",
                pacing: "balanced",
                includeSpeakers: true,
              })
            }
            onTimeUpdate={setCurrentTime}
            onLoadedMetadata={handleLoadedMetadata}
            onPlayStateChange={setIsPlaying}
            onTogglePlay={handleTogglePlay}
            onSeek={handleSeek}
            onToggleMute={handleToggleMute}
            onSelectCue={(cue) => setSelectedCueId(cue.id)}
            onTimelineDragStart={handleTimelineDragStart}
            onTimelineCueChange={handleTimelineCueChange}
          />
        </section>

        {/* Right: Studio Inspector */}
        <aside className="w-full lg:w-[430px] xl:w-[460px] border-t lg:border-t-0 lg:border-l border-slate-800/80 bg-[#0B1120]/60 flex flex-col min-h-[440px] lg:min-h-0 shrink-0">
          {/* Inspector Mode Tabs */}
          <div className="px-4 pt-3 pb-2.5 border-b border-slate-800/80 shrink-0">
            <div className="grid grid-cols-3 gap-1 p-1 bg-slate-900 rounded-lg border border-slate-800">
              <button
                type="button"
                onClick={() => setActiveTab("captions")}
                className={`py-2 px-2 text-xs font-medium rounded-md flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
                  activeTab === "captions"
                    ? "bg-slate-800 text-slate-50"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                <Captions className="w-3.5 h-3.5" />
                Captions
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("style")}
                className={`py-2 px-2 text-xs font-medium rounded-md flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
                  activeTab === "style"
                    ? "bg-slate-800 text-slate-50"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                <Palette className="w-3.5 h-3.5" />
                Style
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("layers")}
                className={`py-2 px-2 text-xs font-medium rounded-md flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
                  activeTab === "layers"
                    ? "bg-slate-800 text-slate-50"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                Layers
              </button>
            </div>
          </div>

          {/* Active Inspector View */}
          <div className="flex-1 flex flex-col min-h-0">
            {activeTab === "captions" && (
              <CaptionsPanel
                hasVideo={Boolean(videoFile)}
                cues={cues}
                currentTime={currentTime}
                selectedCueId={selectedCueId}
                detectedLanguage={detectedLanguage}
                videoSummary={videoSummary}
                isGenerating={isGeneratingCaptions}
                isTranslating={isTranslating}
                errorMsg={captionError}
                canUndo={undoStack.length > 0}
                canRedo={redoStack.length > 0}
                autosavedAt={autosavedAt}
                uploadProgress={uploadProgress}
                onUndo={handleUndo}
                onRedo={handleRedo}
                onPauseUpload={handlePauseUpload}
                onResumeUpload={handleResumeUpload}
                onGenerateCaptions={handleGenerateCaptions}
                onTranslateCaptions={handleTranslateCaptions}
                onUpdateCue={handleUpdateCue}
                onUpdateCueWords={handleUpdateCueWords}
                onDeleteCue={handleDeleteCue}
                onSplitCue={handleSplitCue}
                onAddCueAtPlayhead={handleAddCueAtPlayhead}
                onSeekToCue={(cue) => {
                  setSelectedCueId(cue.id);
                  handleSeek(cue.startSeconds + 0.02);
                }}
                onRemoveFillers={handleRemoveFillers}
              />
            )}

            {activeTab === "style" && (
              <StylePanel
                style={captionStyle}
                speakers={allSpeakers}
                onChange={(patch) =>
                  setCaptionStyle((prev) => ({ ...prev, ...patch }))
                }
                onApplyPreset={handleApplyPreset}
              />
            )}

            {activeTab === "layers" && (
              <LayersPanel
                svgString={sanitizedSvg}
                overlayConfig={overlayConfig}
                isGeneratingSvg={isGeneratingSvg}
                svgError={svgError}
                onUpdateSvg={(next) => setSanitizedSvg(sanitizeSvg(next))}
                onUpdateOverlayConfig={(patch) =>
                  setOverlayConfig((prev) => ({ ...prev, ...patch }))
                }
                onGenerateSvg={handleGenerateSvg}
              />
            )}
          </div>
        </aside>
      </main>

      {/* Export Settings Modal */}
      {showExportDialog && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-[#0B1120] border border-slate-800 rounded-xl p-6 space-y-5">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-slate-100">
                Export Video &amp; Subtitles
              </h2>
              <button
                type="button"
                onClick={() => setShowExportDialog(false)}
                className="p-1 text-slate-400 hover:text-slate-100 rounded cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Format &amp; Resolution
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setExportSettings((s) => ({
                        ...s,
                        aspectMode: "shorts-9-16",
                      }))
                    }
                    className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                      exportSettings.aspectMode === "shorts-9-16"
                        ? "border-[#FFD629] bg-[#FFD629]/10"
                        : "border-slate-800 bg-slate-900/60 hover:border-slate-700"
                    }`}
                  >
                    <div className="text-xs font-semibold text-slate-100">
                      9:16 Vertical Shorts
                    </div>
                    <div className="font-mono text-[11px] text-slate-400 mt-0.5">
                      1080 × 1920
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      setExportSettings((s) => ({
                        ...s,
                        aspectMode: "original",
                      }))
                    }
                    className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                      exportSettings.aspectMode === "original"
                        ? "border-[#FFD629] bg-[#FFD629]/10"
                        : "border-slate-800 bg-slate-900/60 hover:border-slate-700"
                    }`}
                  >
                    <div className="text-xs font-semibold text-slate-100">
                      Original Aspect
                    </div>
                    <div className="font-mono text-[11px] text-slate-400 mt-0.5">
                      {videoMeta?.width ?? 1280} × {videoMeta?.height ?? 720}
                    </div>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    Bitrate Quality
                  </label>
                  <select
                    value={exportSettings.quality}
                    onChange={(e) =>
                      setExportSettings((s) => ({
                        ...s,
                        quality: e.target.value as ExportQuality,
                      }))
                    }
                    className="w-full h-9 px-2.5 text-xs bg-slate-900 border border-slate-700/80 rounded-lg text-slate-100 focus:outline-none focus:border-[#FFD629]"
                  >
                    <option value="standard">Standard (4 Mbps)</option>
                    <option value="high">High (8 Mbps)</option>
                    <option value="ultra">Studio Ultra (14 Mbps)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    Frame Rate (FPS)
                  </label>
                  <select
                    value={exportSettings.fps}
                    onChange={(e) =>
                      setExportSettings((s) => ({
                        ...s,
                        fps: Number(e.target.value) as ExportFps,
                      }))
                    }
                    className="w-full h-9 px-2.5 text-xs bg-slate-900 border border-slate-700/80 rounded-lg text-slate-100 focus:outline-none focus:border-[#FFD629]"
                  >
                    <option value={24}>24 fps</option>
                    <option value={30}>30 fps</option>
                    <option value={60}>60 fps</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-800/80">
              <button
                type="button"
                disabled={cues.length === 0}
                onClick={() => handleDownloadSubtitles("srt")}
                className="px-3 py-2 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg flex items-center gap-1.5 disabled:opacity-40 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Download .SRT
              </button>

              <button
                type="button"
                onClick={handleStartExport}
                className="px-5 py-2 text-xs font-bold text-slate-950 bg-[#FFD629] hover:bg-amber-300 rounded-lg transition-colors cursor-pointer"
              >
                Render &amp; Download Video
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Burned-In Video Export Progress Modal */}
      {(isExporting || exportError) && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-[#0B1120] border border-slate-800 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-slate-100">
                {exportError ? "Export Issue" : "Rendering Captioned Video"}
              </h2>
              {exportError && (
                <button
                  type="button"
                  onClick={() => setExportError(null)}
                  className="p-1 text-slate-400 hover:text-slate-100 rounded cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {exportError ? (
              <p className="text-sm text-red-300 leading-relaxed">
                {exportError}
              </p>
            ) : (
              <>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Rendering{" "}
                  {exportSettings.aspectMode === "shorts-9-16"
                    ? "1080×1920 9:16 Shorts"
                    : "original resolution"}{" "}
                  at {exportSettings.fps} fps with animated captions
                  {overlayConfig.enabled && sanitizedSvg
                    ? " and SVG overlay"
                    : ""}
                  . Keep this tab open until encoding finishes.
                </p>

                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-300 flex items-center gap-2">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[#FFD629]" />
                      Encoding frames...
                    </span>
                    <span className="font-mono tabular-nums text-[#FFD629]">
                      {exportProgress}%
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className="h-full bg-[#FFD629] transition-all duration-150"
                      style={{ width: `${exportProgress}%` }}
                    />
                  </div>
                </div>

                <div className="flex justify-end pt-1">
                  <button
                    type="button"
                    onClick={() => exportAbortRef.current?.abort()}
                    className="px-4 py-2 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg cursor-pointer"
                  >
                    Cancel Export
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
