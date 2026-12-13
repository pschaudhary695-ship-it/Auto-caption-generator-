import React, { useEffect, useRef, useState } from "react";
import {
  Play,
  Pause,
  RotateCcw,
  RotateCw,
  Volume2,
  VolumeX,
  Upload,
  Film,
  Loader2,
  Wand2,
} from "lucide-react";
import type {
  CaptionCue,
  CaptionStyle,
  ExportAspectMode,
  SvgOverlayConfig,
  UploadProgressState,
  VideoMetadata,
} from "../types/studio";
import {
  computeAnimatedCueFrame,
  formatTimestamp,
  hexToRgba,
  splitTokensIntoBalancedLines,
} from "../utils/subtitles";

interface VideoStageProps {
  videoUrl: string | null;
  videoMeta: VideoMetadata | null;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  currentTime: number;
  isPlaying: boolean;
  isMuted: boolean;
  cues: CaptionCue[];
  allSpeakers: string[];
  waveformPeaks: number[];
  previewAspectMode: ExportAspectMode;
  activeCueId: string | null;
  captionStyle: CaptionStyle;
  sanitizedSvg: string;
  overlayConfig: SvgOverlayConfig;
  isLoadingSample: boolean;
  isGeneratingCaptions: boolean;
  uploadProgress: UploadProgressState;
  validationError: string | null;
  onPreviewAspectChange: (mode: ExportAspectMode) => void;
  onFileSelected: (file: File) => void;
  onLoadSample: () => void;
  onQuickAutoCaption: () => void;
  onTimeUpdate: (time: number) => void;
  onLoadedMetadata: (meta: { duration: number; width: number; height: number }) => void;
  onPlayStateChange: (playing: boolean) => void;
  onTogglePlay: () => void;
  onSeek: (time: number) => void;
  onToggleMute: () => void;
  onSelectCue: (cue: CaptionCue) => void;
  onTimelineDragStart: () => void;
  onTimelineCueChange: (id: string, startSeconds: number, endSeconds: number) => void;
}

type DragMode = "move" | "resize-start" | "resize-end";

export const VideoStage: React.FC<VideoStageProps> = ({
  videoUrl,
  videoMeta,
  videoRef,
  currentTime,
  isPlaying,
  isMuted,
  cues,
  allSpeakers,
  waveformPeaks,
  previewAspectMode,
  activeCueId,
  captionStyle,
  sanitizedSvg,
  overlayConfig,
  isLoadingSample,
  isGeneratingCaptions,
  uploadProgress,
  validationError,
  onPreviewAspectChange,
  onFileSelected,
  onLoadSample,
  onQuickAutoCaption,
  onTimeUpdate,
  onLoadedMetadata,
  onPlayStateChange,
  onTogglePlay,
  onSeek,
  onToggleMute,
  onSelectCue,
  onTimelineDragStart,
  onTimelineCueChange,
}) => {
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [rafTime, setRafTime] = useState(currentTime);
  const timelineRef = useRef<HTMLDivElement | null>(null);
  const dropInputRef = useRef<HTMLInputElement | null>(null);
  const browseAllInputRef = useRef<HTMLInputElement | null>(null);

  const dragStateRef = useRef<{
    cueId: string;
    mode: DragMode;
    startClientX: number;
    origStart: number;
    origEnd: number;
  } | null>(null);
  const didDragRef = useRef(false);

  useEffect(() => {
    setRafTime(currentTime);
  }, [currentTime]);

  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;
    const tick = () => {
      if (videoRef.current) {
        setRafTime(videoRef.current.currentTime);
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, videoRef]);

  const duration = videoMeta?.durationSeconds || 0;

  useEffect(() => {
    const handlePointerMove = (ev: PointerEvent) => {
      const drag = dragStateRef.current;
      if (!drag || !timelineRef.current || duration <= 0) return;

      const rect = timelineRef.current.getBoundingClientRect();
      const deltaPx = ev.clientX - drag.startClientX;
      if (Math.abs(deltaPx) > 3) {
        didDragRef.current = true;
      }
      const deltaSec = (deltaPx / rect.width) * duration;

      if (drag.mode === "move") {
        const len = drag.origEnd - drag.origStart;
        const nextStart = Math.max(0, Math.min(duration - len, drag.origStart + deltaSec));
        const nextEnd = nextStart + len;
        onTimelineCueChange(
          drag.cueId,
          Number(nextStart.toFixed(2)),
          Number(nextEnd.toFixed(2))
        );
      } else if (drag.mode === "resize-start") {
        const nextStart = Math.max(
          0,
          Math.min(drag.origEnd - 0.3, drag.origStart + deltaSec)
        );
        onTimelineCueChange(
          drag.cueId,
          Number(nextStart.toFixed(2)),
          drag.origEnd
        );
      } else if (drag.mode === "resize-end") {
        const nextEnd = Math.min(
          duration,
          Math.max(drag.origStart + 0.3, drag.origEnd + deltaSec)
        );
        onTimelineCueChange(
          drag.cueId,
          drag.origStart,
          Number(nextEnd.toFixed(2))
        );
      }
    };

    const handlePointerUp = () => {
      dragStateRef.current = null;
      window.setTimeout(() => {
        didDragRef.current = false;
      }, 0);
    };

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
    };
  }, [duration, onTimelineCueChange]);

  const startCueDrag = (
    e: React.PointerEvent,
    cue: CaptionCue,
    mode: DragMode
  ) => {
    e.stopPropagation();
    didDragRef.current = false;
    onTimelineDragStart();
    onSelectCue(cue);
    dragStateRef.current = {
      cueId: cue.id,
      mode,
      startClientX: e.clientX,
      origStart: cue.startSeconds,
      origEnd: cue.endSeconds,
    };
  };

  const renderTime = isPlaying ? rafTime : currentTime;

  const activeCue = cues.find(
    (c) => renderTime >= c.startSeconds && renderTime <= c.endSeconds
  );

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDraggingFile(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      onFileSelected(file);
    }
  };

  const handleTimelineClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!timelineRef.current || !duration) return;
    const rect = timelineRef.current.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    onSeek(ratio * duration);
  };

  const getOverlayPositionClasses = () => {
    switch (overlayConfig.anchor) {
      case "top-left":
        return "top-[5%] left-[4%]";
      case "top-right":
        return "top-[5%] right-[4%]";
      case "bottom-left":
        return "bottom-[5%] left-[4%]";
      case "bottom-right":
        return "bottom-[5%] right-[4%]";
      case "center":
        return "top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2";
    }
  };

  const getCaptionPlacementStyle = (): React.CSSProperties => {
    if (captionStyle.position === "top") {
      return { top: `${captionStyle.verticalMarginPct}%` };
    }
    if (captionStyle.position === "middle") {
      return { top: "50%", transform: "translateY(-50%)" };
    }
    if (captionStyle.position === "lower-middle") {
      return { bottom: "22%" };
    }
    return { bottom: `${captionStyle.verticalMarginPct}%` };
  };

  const activeFrame = activeCue
    ? computeAnimatedCueFrame(activeCue, captionStyle, renderTime, allSpeakers)
    : null;

  const renderAnimatedLines = () => {
    if (!activeFrame) return null;
    const lines = splitTokensIntoBalancedLines(activeFrame.tokens, 26);

    return lines.map((lineTokens, lineIdx) => (
      <div
        key={`line-${lineIdx}`}
        className="flex flex-wrap items-center justify-center gap-x-[0.26em] leading-[1.24]"
      >
        {lineTokens.map((token, tokenIdx) => (
          <span
            key={`tok-${lineIdx}-${tokenIdx}`}
            className="inline-block origin-center will-change-transform"
            style={{
              color: token.color,
              transform:
                token.scale !== 1 ? `scale(${token.scale.toFixed(3)})` : undefined,
              filter:
                token.highlightAmount > 0.15 && captionStyle.highlightIntensity > 10
                  ? `drop-shadow(0 0 8px ${hexToRgba(
                      activeFrame.activeAccentColor,
                      0.26 *
                        token.highlightAmount *
                        (captionStyle.highlightIntensity / 100)
                    )})`
                  : undefined,
            }}
          >
            {token.text}
          </span>
        ))}
      </div>
    ));
  };

  if (!videoUrl) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-6 lg:p-10 min-h-[420px]">
        <input
          ref={dropInputRef}
          type="file"
          accept="video/*,video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov,.MP4,.WEBM,.MOV"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) onFileSelected(f);
            e.currentTarget.value = "";
          }}
        />
        <input
          ref={browseAllInputRef}
          type="file"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) onFileSelected(f);
            e.currentTarget.value = "";
          }}
        />
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDraggingFile(true);
          }}
          onDragLeave={() => setIsDraggingFile(false)}
          onDrop={handleDrop}
          className={`w-full max-w-2xl rounded-xl border border-dashed p-10 lg:p-14 flex flex-col items-center text-center transition-colors ${
            isDraggingFile
              ? "border-[#FFD629] bg-[#FFD629]/5"
              : "border-slate-700/80 bg-[#0C1220]"
          }`}
        >
          <div className="w-12 h-12 rounded-xl bg-slate-800/80 border border-slate-700 flex items-center justify-center mb-5 text-[#FFD629]">
            <Film className="w-6 h-6" />
          </div>
          <h1 className="font-display text-2xl font-semibold text-slate-100 tracking-tight mb-2">
            Add podcast Shorts captions
          </h1>
          <p className="text-sm text-slate-400 max-w-md leading-relaxed mb-7">
            Drop an MP4, WebM, or MOV file up to 1 GB to transcribe spoken words
            with timestamps, inspect the audio waveform, remove fillers, and
            export at 1080×1920.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => dropInputRef.current?.click()}
              className="px-5 py-2.5 text-sm font-bold text-slate-950 bg-[#FFD629] hover:bg-amber-300 rounded-lg transition-colors flex items-center gap-2 whitespace-nowrap cursor-pointer"
            >
              <Upload className="w-4 h-4" />
              Choose Video File
            </button>
            <button
              type="button"
              onClick={() => browseAllInputRef.current?.click()}
              className="px-4 py-2.5 text-sm font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              Browse Device Files
            </button>
            <button
              type="button"
              onClick={onLoadSample}
              disabled={isLoadingSample}
              className="px-4 py-2.5 text-sm font-medium text-slate-300 bg-slate-900 hover:bg-slate-800 border border-slate-700/80 rounded-lg transition-colors whitespace-nowrap disabled:opacity-50 cursor-pointer"
            >
              {isLoadingSample ? "Preparing Sample..." : "Load Sample Clip"}
            </button>
          </div>
          <p className="mt-5 text-xs text-slate-500 max-w-md leading-relaxed">
            Supports MP4, WebM, MOV up to 1 GB (1024 MB) · No duration limit. If
            a long video is hidden in your gallery picker, use{" "}
            <button
              type="button"
              onClick={() => browseAllInputRef.current?.click()}
              className="text-[#FFD629] underline underline-offset-2 hover:text-amber-300 cursor-pointer"
            >
              Browse Device Files
            </button>
            .
          </p>
          {validationError && (
            <p className="mt-4 px-3.5 py-2 rounded-lg bg-red-950/60 border border-red-800/70 text-xs text-red-200 max-w-md">
              {validationError}
            </p>
          )}
        </div>
      </div>
    );
  }

  const playheadPct = duration > 0 ? Math.min(100, (renderTime / duration) * 100) : 0;
  const sizeMb = videoMeta ? (videoMeta.sizeBytes / (1024 * 1024)).toFixed(1) : "0.0";
  const isVerticalPreview = previewAspectMode === "shorts-9-16";

  return (
    <div className="flex-1 flex flex-col min-w-0 p-4 lg:p-6 gap-3.5">
      {/* Unboxed Metadata + Aspect Frame Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-400">
        {videoMeta && (
          <div className="flex items-center gap-2 truncate min-w-0">
            <span className="text-slate-200 font-medium truncate">
              {videoMeta.name}
            </span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums whitespace-nowrap">
              {isVerticalPreview ? "1080×1920" : `${videoMeta.width}×${videoMeta.height}`}
            </span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums whitespace-nowrap">{sizeMb} MB</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums whitespace-nowrap">
              {cues.length} {cues.length === 1 ? "cue" : "cues"}
            </span>
          </div>
        )}

        <div className="flex items-center gap-1 p-0.5 bg-slate-900 border border-slate-800 rounded-lg shrink-0">
          <button
            type="button"
            onClick={() => onPreviewAspectChange("original")}
            className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              previewAspectMode === "original"
                ? "bg-slate-800 text-slate-100"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            Original
          </button>
          <button
            type="button"
            onClick={() => onPreviewAspectChange("shorts-9-16")}
            className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              previewAspectMode === "shorts-9-16"
                ? "bg-[#FFD629] text-slate-950 font-semibold"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            9:16 Shorts
          </button>
        </div>
      </div>

      {/* Video Viewport Container */}
      <div className="relative flex-1 min-h-[260px] max-h-[58vh] bg-[#04070E] rounded-xl border border-slate-800/90 flex items-center justify-center overflow-hidden p-2">
        <div
          className={`relative flex items-center justify-center overflow-hidden rounded-lg bg-black ${
            isVerticalPreview
              ? "h-full aspect-[9/16] max-h-[55vh] max-w-full"
              : "max-w-full max-h-full"
          }`}
        >
          <video
            ref={videoRef}
            src={videoUrl}
            muted={isMuted}
            playsInline
            onClick={onTogglePlay}
            onTimeUpdate={(e) => onTimeUpdate(e.currentTarget.currentTime)}
            onPlay={() => onPlayStateChange(true)}
            onPause={() => onPlayStateChange(false)}
            onEnded={() => onPlayStateChange(false)}
            onLoadedMetadata={(e) => {
              const v = e.currentTarget;
              onLoadedMetadata({
                duration: v.duration || 0,
                width: v.videoWidth || 1280,
                height: v.videoHeight || 720,
              });
            }}
            className={
              isVerticalPreview
                ? "w-full h-full object-cover block cursor-pointer"
                : "max-h-[55vh] max-w-full w-auto h-auto block cursor-pointer"
            }
          />

          {/* Live Sanitized SVG Overlay Layer */}
          {overlayConfig.enabled && sanitizedSvg && (
            <div
              className={`absolute pointer-events-none z-10 ${getOverlayPositionClasses()}`}
              style={{
                width: `${overlayConfig.scalePct}%`,
                opacity: overlayConfig.opacity,
              }}
              dangerouslySetInnerHTML={{ __html: sanitizedSvg }}
            />
          )}

          {/* Live Scrim Backdrop when scrim mode is selected */}
          {activeCue &&
            captionStyle.backdrop === "scrim" &&
            (captionStyle.position === "bottom" ||
              captionStyle.position === "lower-middle") && (
              <div
                className="absolute inset-x-0 bottom-0 h-2/5 pointer-events-none z-10"
                style={{
                  background: `linear-gradient(to top, ${hexToRgba(
                    captionStyle.backgroundColor,
                    captionStyle.backgroundOpacity
                  )} 0%, rgba(0,0,0,0) 100%)`,
                }}
              />
            )}

          {/* Live Synchronized Caption Overlay */}
          {activeCue && activeFrame && activeFrame.opacity > 0.01 && (
            <div
              className="absolute inset-x-0 px-[8%] flex justify-center pointer-events-none z-20"
              style={getCaptionPlacementStyle()}
            >
              <div
                className="text-center max-w-full tracking-tight will-change-transform"
                style={{
                  fontFamily: `"${captionStyle.fontFamily}", sans-serif`,
                  fontWeight: captionStyle.fontWeight || 800,
                  fontSize: isVerticalPreview
                    ? `clamp(14px, ${(captionStyle.fontSizePx / 720) * 34}vh, 32px)`
                    : `clamp(15px, ${(captionStyle.fontSizePx / 720) * 52}vh, 44px)`,
                  opacity: activeFrame.opacity,
                  transform: `translate3d(0, ${activeFrame.translateYPx.toFixed(
                    2
                  )}px, 0) scale(${activeFrame.cueScale.toFixed(3)})`,
                  backgroundColor:
                    captionStyle.backdrop === "box"
                      ? hexToRgba(
                          captionStyle.backgroundColor,
                          captionStyle.backgroundOpacity
                        )
                      : "transparent",
                  padding: captionStyle.backdrop === "box" ? "0.32em 0.65em" : "0",
                  borderRadius: captionStyle.backdrop === "box" ? "10px" : "0",
                  paintOrder: "stroke fill",
                  WebkitTextStroke:
                    captionStyle.outlineThickness > 0
                      ? `${(
                          (captionStyle.outlineThickness /
                            Math.max(16, captionStyle.fontSizePx)) *
                          2
                        ).toFixed(3)}em #000000`
                      : "0px transparent",
                  textShadow: "0 3px 8px rgba(0,0,0,0.75)",
                }}
              >
                {renderAnimatedLines()}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Transport & Audio Waveform Editable Timeline */}
      <div className="border border-slate-800/80 bg-[#0B1120] rounded-xl p-3.5 flex flex-col gap-3">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onTogglePlay}
              aria-label={isPlaying ? "Pause video" : "Play video"}
              className="w-9 h-9 rounded-lg bg-[#FFD629] hover:bg-amber-300 text-slate-950 flex items-center justify-center transition-colors cursor-pointer"
            >
              {isPlaying ? (
                <Pause className="w-4 h-4 fill-current" />
              ) : (
                <Play className="w-4 h-4 fill-current ml-0.5" />
              )}
            </button>
            <button
              type="button"
              onClick={() => onSeek(Math.max(0, renderTime - 1))}
              aria-label="Step back 1 second"
              className="w-9 h-9 rounded-lg bg-slate-800/80 hover:bg-slate-800 text-slate-300 flex items-center justify-center transition-colors cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => onSeek(Math.min(duration, renderTime + 1))}
              aria-label="Step forward 1 second"
              className="w-9 h-9 rounded-lg bg-slate-800/80 hover:bg-slate-800 text-slate-300 flex items-center justify-center transition-colors cursor-pointer"
            >
              <RotateCw className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onToggleMute}
              aria-label={isMuted ? "Unmute video" : "Mute video"}
              className="w-9 h-9 rounded-lg bg-slate-800/80 hover:bg-slate-800 text-slate-300 flex items-center justify-center transition-colors cursor-pointer"
            >
              {isMuted ? (
                <VolumeX className="w-4 h-4" />
              ) : (
                <Volume2 className="w-4 h-4" />
              )}
            </button>
          </div>

          <div className="flex items-center gap-3">
            {isGeneratingCaptions ? (
              <span className="text-xs text-[#FFD629] flex items-center gap-1.5 whitespace-nowrap tabular-nums">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                {uploadProgress.phase === "uploading"
                  ? `Uploading ${uploadProgress.percent}%`
                  : uploadProgress.phase === "processing"
                    ? `${uploadProgress.stageLabel}`
                    : "Adding captions..."}
              </span>
            ) : cues.length === 0 ? (
              <button
                type="button"
                onClick={onQuickAutoCaption}
                className="px-3 py-1.5 text-xs font-semibold text-slate-950 bg-[#FFD629] hover:bg-amber-300 rounded-lg flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer"
              >
                <Wand2 className="w-3.5 h-3.5" />
                Auto-Caption
              </button>
            ) : (
              <span className="hidden sm:inline text-[11px] text-slate-500">
                Drag cue edges to adjust timing
              </span>
            )}

            <div className="font-mono text-xs tabular-nums text-slate-300 whitespace-nowrap">
              <span className="text-slate-100">{formatTimestamp(renderTime)}</span>
              <span className="text-slate-500 mx-1.5">/</span>
              <span className="text-slate-400">{formatTimestamp(duration)}</span>
            </div>
          </div>
        </div>

        {/* Audio Waveform + Draggable/Resizable Caption Blocks */}
        <div
          ref={timelineRef}
          onClick={handleTimelineClick}
          role="slider"
          aria-label="Audio waveform and caption timeline"
          aria-valuemin={0}
          aria-valuemax={duration}
          aria-valuenow={renderTime}
          tabIndex={0}
          className="relative h-14 rounded-lg bg-[#060912] border border-slate-800 overflow-hidden cursor-pointer select-none touch-none"
        >
          {/* Audio Waveform Bars */}
          {waveformPeaks.length > 0 && (
            <div
              aria-hidden="true"
              className="absolute inset-0 flex items-center justify-between gap-[1px] px-1 pointer-events-none opacity-45"
            >
              {waveformPeaks.map((amp, i) => (
                <div
                  key={i}
                  className="flex-1 bg-slate-500 rounded-full"
                  style={{ height: `${Math.max(10, Math.round(amp * 86))}%` }}
                />
              ))}
            </div>
          )}

          {/* Draggable & Resizable Caption Cue Blocks */}
          {duration > 0 &&
            cues.map((cue) => {
              const leftPct = (cue.startSeconds / duration) * 100;
              const widthPct = Math.max(
                1.2,
                ((cue.endSeconds - cue.startSeconds) / duration) * 100
              );
              const isSelected =
                cue.id === activeCueId ||
                (renderTime >= cue.startSeconds && renderTime <= cue.endSeconds);

              return (
                <div
                  key={cue.id}
                  title={`${cue.text} (${formatTimestamp(
                    cue.startSeconds
                  )} - ${formatTimestamp(cue.endSeconds)})`}
                  onPointerDown={(e) => startCueDrag(e, cue, "move")}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (didDragRef.current) return;
                    onSeek(cue.startSeconds + 0.02);
                    onSelectCue(cue);
                  }}
                  style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                  className={`group absolute top-2 bottom-2 rounded border flex items-center overflow-hidden transition-colors cursor-grab active:cursor-grabbing ${
                    isSelected
                      ? "bg-[#FFD629]/25 border-[#FFD629] text-amber-50 z-10"
                      : "bg-slate-800/80 border-slate-600/80 text-slate-200 hover:bg-slate-700/85"
                  }`}
                >
                  {/* Left Trim Handle */}
                  <div
                    onPointerDown={(e) => startCueDrag(e, cue, "resize-start")}
                    onClick={(e) => e.stopPropagation()}
                    title="Drag left edge to trim start"
                    className="w-1.5 h-full shrink-0 cursor-ew-resize hover:bg-[#FFD629]/70"
                  />
                  <span className="flex-1 text-[10px] font-medium px-1 truncate pointer-events-none">
                    {cue.text}
                  </span>
                  {/* Right Trim Handle */}
                  <div
                    onPointerDown={(e) => startCueDrag(e, cue, "resize-end")}
                    onClick={(e) => e.stopPropagation()}
                    title="Drag right edge to trim end"
                    className="w-1.5 h-full shrink-0 cursor-ew-resize hover:bg-[#FFD629]/70"
                  />
                </div>
              );
            })}

          {/* Playhead */}
          <div
            className="absolute top-0 bottom-0 w-0.5 bg-[#FFD629] pointer-events-none z-20"
            style={{ left: `${playheadPct}%` }}
          />
        </div>
      </div>
    </div>
  );
};
