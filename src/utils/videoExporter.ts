import type {
  CaptionCue,
  CaptionStyle,
  ExportSettings,
  SvgOverlayConfig,
} from "../types/studio";
import { drawCaptionOnCanvas } from "./subtitles";

export function drawSvgImageOnCanvas(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  canvasWidth: number,
  canvasHeight: number,
  overlay: SvgOverlayConfig
): void {
  if (!overlay.enabled || !img.complete || img.naturalWidth === 0) return;

  const targetWidth = canvasWidth * (overlay.scalePct / 100);
  const aspect = img.naturalHeight / img.naturalWidth || 0.35;
  const targetHeight = targetWidth * aspect;
  const padX = canvasWidth * 0.04;
  const padY = canvasHeight * 0.05;

  let x = padX;
  let y = padY;

  switch (overlay.anchor) {
    case "top-left":
      x = padX;
      y = padY;
      break;
    case "top-right":
      x = canvasWidth - targetWidth - padX;
      y = padY;
      break;
    case "bottom-left":
      x = padX;
      y = canvasHeight - targetHeight - padY;
      break;
    case "bottom-right":
      x = canvasWidth - targetWidth - padX;
      y = canvasHeight - targetHeight - padY;
      break;
    case "center":
      x = (canvasWidth - targetWidth) / 2;
      y = (canvasHeight - targetHeight) / 2;
      break;
  }

  ctx.save();
  ctx.globalAlpha = overlay.opacity;
  ctx.drawImage(img, x, y, targetWidth, targetHeight);
  ctx.restore();
}

function drawVideoCenterCover(
  ctx: CanvasRenderingContext2D,
  video: HTMLVideoElement,
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number
) {
  const srcRatio = srcW / srcH;
  const dstRatio = dstW / dstH;

  if (Math.abs(srcRatio - dstRatio) < 0.01) {
    ctx.drawImage(video, 0, 0, dstW, dstH);
    return;
  }

  let sx = 0;
  let sy = 0;
  let sw = srcW;
  let sh = srcH;

  if (srcRatio > dstRatio) {
    // Source is wider than 9:16 -> crop left/right cleanly centered
    sw = srcH * dstRatio;
    sx = (srcW - sw) / 2;
  } else {
    // Source is taller -> crop top/bottom cleanly centered
    sh = srcW / dstRatio;
    sy = (srcH - sh) / 2;
  }

  ctx.drawImage(video, sx, sy, sw, sh, 0, 0, dstW, dstH);
}

export async function svgStringToImage(svgString: string): Promise<HTMLImageElement | null> {
  if (!svgString.trim()) return null;
  const blob = new Blob([svgString], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("Failed to rasterize SVG layer."));
      img.src = url;
    });
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export interface ExportVideoOptions {
  videoUrl: string;
  cues: CaptionCue[];
  style: CaptionStyle;
  allSpeakers: string[];
  svgString: string;
  overlayConfig: SvgOverlayConfig;
  exportSettings: ExportSettings;
  onProgress: (progressPct: number) => void;
  signal: AbortSignal;
}

export async function exportBurnedInVideo({
  videoUrl,
  cues,
  style,
  allSpeakers,
  svgString,
  overlayConfig,
  exportSettings,
  onProgress,
  signal,
}: ExportVideoOptions): Promise<{ blob: Blob; extension: string }> {
  const exportVideo = document.createElement("video");
  exportVideo.src = videoUrl;
  exportVideo.crossOrigin = "anonymous";
  exportVideo.playsInline = true;
  exportVideo.preload = "auto";

  await new Promise<void>((resolve, reject) => {
    exportVideo.onloadedmetadata = () => resolve();
    exportVideo.onerror = () => reject(new Error("Could not load video for export."));
  });

  if (typeof document !== "undefined" && document.fonts?.ready) {
    await document.fonts.ready.catch(() => {});
  }

  const srcWidth = exportVideo.videoWidth || 1280;
  const srcHeight = exportVideo.videoHeight || 720;
  const duration = exportVideo.duration || 1;

  const isVerticalShorts = exportSettings.aspectMode === "shorts-9-16";
  const width = isVerticalShorts ? 1080 : srcWidth;
  const height = isVerticalShorts ? 1920 : srcHeight;

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Canvas 2D context is unavailable.");
  }

  const svgImage =
    overlayConfig.enabled && svgString.trim()
      ? await svgStringToImage(svgString)
      : null;

  const fps = exportSettings.fps || 30;
  const videoBitsPerSecond =
    exportSettings.quality === "ultra"
      ? 14_000_000
      : exportSettings.quality === "standard"
        ? 4_000_000
        : 8_000_000;

  const canvasStream = canvas.captureStream(fps);

  let audioCtx: AudioContext | null = null;
  try {
    const streamWithAudio = canvasStream;
    audioCtx = new AudioContext();
    const source = audioCtx.createMediaElementSource(exportVideo);
    const dest = audioCtx.createMediaStreamDestination();
    source.connect(dest);
    dest.stream.getAudioTracks().forEach((track) => {
      streamWithAudio.addTrack(track);
    });
  } catch {
    // Video may have no audio track or browser prevented capture; continue with video-only stream
  }

  const preferredMimeTypes = [
    "video/webm;codecs=vp9,opus",
    "video/webm;codecs=vp8,opus",
    "video/webm",
    "video/mp4",
  ];
  const selectedMime =
    preferredMimeTypes.find((m) => MediaRecorder.isTypeSupported(m)) || "";

  const recorder = selectedMime
    ? new MediaRecorder(canvasStream, {
        mimeType: selectedMime,
        videoBitsPerSecond,
      })
    : new MediaRecorder(canvasStream, { videoBitsPerSecond });

  const chunks: Blob[] = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) {
      chunks.push(ev.data);
    }
  };

  let rafId = 0;

  const cleanup = () => {
    cancelAnimationFrame(rafId);
    exportVideo.pause();
    exportVideo.src = "";
    if (audioCtx && audioCtx.state !== "closed") {
      audioCtx.close().catch(() => {});
    }
  };

  if (signal.aborted) {
    cleanup();
    throw new Error("Export cancelled.");
  }

  return await new Promise<{ blob: Blob; extension: string }>((resolve, reject) => {
    const onAbort = () => {
      if (recorder.state !== "inactive") {
        recorder.stop();
      }
      cleanup();
      reject(new Error("Export cancelled."));
    };

    signal.addEventListener("abort", onAbort, { once: true });

    recorder.onstop = () => {
      signal.removeEventListener("abort", onAbort);
      cleanup();
      const mimeType = recorder.mimeType || selectedMime || "video/webm";
      const extension = mimeType.includes("mp4") ? "mp4" : "webm";
      resolve({
        blob: new Blob(chunks, { type: mimeType }),
        extension,
      });
    };

    recorder.onerror = () => {
      signal.removeEventListener("abort", onAbort);
      cleanup();
      reject(new Error("MediaRecorder failed during video export."));
    };

    const renderFrame = () => {
      if (signal.aborted) return;

      drawVideoCenterCover(ctx, exportVideo, srcWidth, srcHeight, width, height);

      if (svgImage && overlayConfig.enabled) {
        drawSvgImageOnCanvas(ctx, svgImage, width, height, overlayConfig);
      }

      const now = exportVideo.currentTime;
      const activeCue = cues.find(
        (c) => now >= c.startSeconds && now <= c.endSeconds
      );
      if (activeCue) {
        drawCaptionOnCanvas(ctx, width, height, activeCue, style, now, allSpeakers);
      }

      const pct = Math.min(99, Math.round((now / duration) * 100));
      onProgress(pct);

      if (!exportVideo.ended && !exportVideo.paused) {
        rafId = requestAnimationFrame(renderFrame);
      }
    };

    exportVideo.onended = () => {
      onProgress(100);
      if (recorder.state !== "inactive") {
        recorder.stop();
      }
    };

    exportVideo.currentTime = 0;
    recorder.start(250);
    exportVideo
      .play()
      .then(() => {
        if (audioCtx && audioCtx.state === "suspended") {
          audioCtx.resume().catch(() => {});
        }
        renderFrame();
      })
      .catch((err) => {
        signal.removeEventListener("abort", onAbort);
        cleanup();
        reject(err);
      });
  });
}

export async function createSampleDemoVideo(): Promise<{
  file: File;
  defaultCues: CaptionCue[];
}> {
  const width = 1280;
  const height = 720;
  const durationSeconds = 8;

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Canvas context unavailable.");
  }

  const stream = canvas.captureStream(30);
  const audioCtx = new AudioContext();
  const dest = audioCtx.createMediaStreamDestination();

  const freqs = [261.63, 329.63, 392.0];
  const oscs = freqs.map((freq) => {
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = "sine";
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.001, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.03, audioCtx.currentTime + 0.5);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + durationSeconds);
    osc.connect(gain);
    gain.connect(dest);
    osc.start();
    osc.stop(audioCtx.currentTime + durationSeconds);
    return osc;
  });

  dest.stream.getAudioTracks().forEach((t) => stream.addTrack(t));

  const recorder = new MediaRecorder(stream, {
    mimeType: MediaRecorder.isTypeSupported("video/webm;codecs=vp8,opus")
      ? "video/webm;codecs=vp8,opus"
      : "video/webm",
  });

  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data.size > 0) chunks.push(e.data);
  };

  const startedAt = performance.now();
  let raf = 0;

  return await new Promise((resolve) => {
    recorder.onstop = () => {
      cancelAnimationFrame(raf);
      oscs.forEach((o) => {
        try {
          o.stop();
        } catch {
          // ignore
        }
      });
      audioCtx.close().catch(() => {});
      const blob = new Blob(chunks, { type: "video/webm" });
      const file = new File([blob], "gurudev-podcast-sample.webm", {
        type: "video/webm",
      });
      resolve({
        file,
        defaultCues: [
          {
            id: "sample-1",
            startSeconds: 0.2,
            endSeconds: 2.7,
            text: "True peace begins when the mind becomes quiet.",
            speaker: "Gurudev",
          },
          {
            id: "sample-2",
            startSeconds: 2.8,
            endSeconds: 5.4,
            text: "Um, like every single breath is an invitation to joy.",
            speaker: "Host",
          },
          {
            id: "sample-3",
            startSeconds: 5.5,
            endSeconds: 7.8,
            text: "Share this wisdom in crisp vertical Shorts.",
            speaker: "Gurudev",
          },
        ],
      });
    };

    const draw = () => {
      const elapsed = (performance.now() - startedAt) / 1000;
      const t = Math.min(elapsed, durationSeconds);

      const bg = ctx.createLinearGradient(0, 0, width, height);
      bg.addColorStop(0, "#090D16");
      bg.addColorStop(0.55, "#111827");
      bg.addColorStop(1, "#1E293B");
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, width, height);

      ctx.strokeStyle = "rgba(148, 163, 184, 0.08)";
      ctx.lineWidth = 1;
      for (let x = 0; x <= width; x += 80) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, height);
        ctx.stroke();
      }
      for (let y = 0; y <= height; y += 80) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
        ctx.stroke();
      }

      const cx = width * (0.28 + 0.44 * (t / durationSeconds));
      const cy = height * 0.42;
      const rad = ctx.createRadialGradient(cx, cy, 20, cx, cy, 320);
      rad.addColorStop(0, "rgba(245, 158, 11, 0.22)");
      rad.addColorStop(1, "rgba(245, 158, 11, 0)");
      ctx.fillStyle = rad;
      ctx.fillRect(0, 0, width, height);

      ctx.fillStyle = "rgba(15, 23, 42, 0.72)";
      ctx.strokeStyle = "rgba(148, 163, 184, 0.25)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(180, 140, 920, 340, 18);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = "#F8FAFC";
      ctx.font = '700 44px "Outfit", sans-serif';
      ctx.textAlign = "center";
      ctx.fillText("Podcast Studio Sample", width / 2, 268);

      ctx.fillStyle = "#94A3B8";
      ctx.font = '500 24px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(
        "Test waveform trimming, speaker styles, filler removal & 9:16 export",
        width / 2,
        322
      );

      ctx.fillStyle = "#FFD629";
      ctx.font = '500 22px "JetBrains Mono", monospace';
      ctx.fillText(
        `00:0${Math.floor(t)}.${Math.floor((t % 1) * 10)} / 00:08.0`,
        width / 2,
        386
      );

      if (elapsed >= durationSeconds) {
        recorder.stop();
      } else {
        raf = requestAnimationFrame(draw);
      }
    };

    recorder.start();
    draw();
  });
}
