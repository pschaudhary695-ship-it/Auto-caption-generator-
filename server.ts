import dotenv from "dotenv";
dotenv.config();

import express from "express";
import fs from "fs";
import path from "path";
import os from "os";
import crypto from "crypto";
import { execFile } from "child_process";
import { promisify } from "util";
import multer from "multer";
import {
  GoogleGenAI,
  Type,
  ThinkingLevel,
  ImageTask,
  createPartFromUri,
} from "@google/genai";

const execFileAsync = promisify(execFile);

const PORT = 3000;
const app = express();

const MAX_UPLOAD_BYTES = 1024 * 1024 * 1024; // 1 GB (1024 MB)
const CHUNK_SIZE_BYTES = 8 * 1024 * 1024; // 8 MB chunks (well below 32 MB proxy limit)

const ALLOWED_EXTENSIONS = new Set([".mp4", ".webm", ".mov"]);
const ALLOWED_MIME_TYPES = new Set([
  "video/mp4",
  "video/webm",
  "video/quicktime",
  "video/x-quicktime",
  "application/mp4",
  "video/mp4v-es",
]);

const uploadDir = path.resolve(os.tmpdir(), "frametype-uploads");
const sessionsDir = path.resolve(uploadDir, "sessions");
fs.mkdirSync(uploadDir, { recursive: true });
fs.mkdirSync(sessionsDir, { recursive: true });

const UPLOAD_ID_REGEX = /^[a-f0-9]{32}$/i;
const JOB_ID_REGEX = /^[a-f0-9]{24,32}$/i;

function getConfinedSessionPaths(uploadId: string) {
  if (!UPLOAD_ID_REGEX.test(uploadId)) {
    throw Object.assign(new Error("Invalid upload session ID."), {
      statusCode: 400,
      code: "INVALID_UPLOAD_ID",
    });
  }
  const metaPath = path.resolve(sessionsDir, `${uploadId}.json`);
  if (!metaPath.startsWith(sessionsDir + path.sep)) {
    throw Object.assign(new Error("Invalid upload session path."), {
      statusCode: 400,
      code: "INVALID_PATH",
    });
  }
  return { metaPath };
}

function getConfinedDataPath(uploadId: string, ext: string): string {
  const safeExt = ALLOWED_EXTENSIONS.has(ext) ? ext : ".mp4";
  const filePath = path.resolve(sessionsDir, `${uploadId}${safeExt}`);
  if (!filePath.startsWith(sessionsDir + path.sep)) {
    throw Object.assign(new Error("Invalid upload data path."), {
      statusCode: 400,
      code: "INVALID_PATH",
    });
  }
  return filePath;
}

interface UploadSessionMeta {
  uploadId: string;
  fileName: string;
  ext: string;
  mimeType: string;
  totalBytes: number;
  uploadedBytes: number;
  fingerprint: string;
  dataPath: string;
  createdAt: number;
  updatedAt: number;
}

async function readSessionMeta(uploadId: string): Promise<UploadSessionMeta | null> {
  const { metaPath } = getConfinedSessionPaths(uploadId);
  try {
    const raw = await fs.promises.readFile(metaPath, "utf-8");
    return JSON.parse(raw) as UploadSessionMeta;
  } catch {
    return null;
  }
}

async function writeSessionMeta(meta: UploadSessionMeta): Promise<void> {
  const { metaPath } = getConfinedSessionPaths(meta.uploadId);
  meta.updatedAt = Date.now();
  await fs.promises.writeFile(metaPath, JSON.stringify(meta), "utf-8");
}

async function cleanupUploadSession(uploadId: string): Promise<void> {
  try {
    const meta = await readSessionMeta(uploadId);
    if (meta?.dataPath && meta.dataPath.startsWith(sessionsDir + path.sep)) {
      await fs.promises.unlink(meta.dataPath).catch(() => {});
    }
    const { metaPath } = getConfinedSessionPaths(uploadId);
    await fs.promises.unlink(metaPath).catch(() => {});
  } catch {
    // ignore cleanup errors
  }
}

async function cleanupStaleSessions(): Promise<void> {
  try {
    const entries = await fs.promises.readdir(sessionsDir);
    const cutoff = Date.now() - 24 * 60 * 60 * 1000;
    for (const entry of entries) {
      if (!entry.endsWith(".json")) continue;
      const full = path.resolve(sessionsDir, entry);
      if (!full.startsWith(sessionsDir + path.sep)) continue;
      const stat = await fs.promises.stat(full).catch(() => null);
      if (stat && stat.mtimeMs < cutoff) {
        const id = entry.replace(/\.json$/, "");
        if (UPLOAD_ID_REGEX.test(id)) {
          await cleanupUploadSession(id);
        }
      }
    }
  } catch {
    // ignore background cleanup failures
  }
}

cleanupStaleSessions();
setInterval(cleanupStaleSessions, 60 * 60 * 1000).unref();

app.use(express.json({ limit: "25mb" }));

// Direct upload middleware (small clips <= 10 MB fast-path; larger videos use chunked /api/uploads/*)
const upload = multer({
  dest: uploadDir,
  limits: {
    fileSize: 30 * 1024 * 1024,
  },
});

function getAiClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === "MY_GEMINI_API_KEY") {
    throw Object.assign(
      new Error(
        "Gemini API key is not configured. Please add GEMINI_API_KEY in Settings > Secrets."
      ),
      { statusCode: 400, code: "API_KEY_MISSING" }
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

function getImageBetaAiClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === "MY_GEMINI_API_KEY") {
    throw Object.assign(
      new Error(
        "Gemini API key is not configured. Please add a billing-enabled GEMINI_API_KEY in Settings > Secrets."
      ),
      { statusCode: 400, code: "API_KEY_MISSING", requiresPaidKey: true }
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      apiVersion: "v1beta",
      timeout: 300_000,
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

function extractReadableGeminiMessage(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed) as {
        error?: { message?: string } | string;
        message?: string;
      };
      if (typeof parsed.error === "object" && parsed.error?.message) {
        return parsed.error.message;
      }
      if (typeof parsed.error === "string") {
        return parsed.error;
      }
      if (parsed.message) {
        return parsed.message;
      }
    } catch {
      // fall back to raw message
    }
  }
  return raw;
}

function formatGeminiError(err: unknown, isPaidModel = false) {
  const rawMessage =
    err instanceof Error ? err.message : typeof err === "string" ? err : "Unknown error";
  const message = extractReadableGeminiMessage(rawMessage);
  const rawStatus =
    typeof err === "object" && err !== null && "statusCode" in err
      ? Number((err as { statusCode?: number }).statusCode)
      : typeof err === "object" && err !== null && "status" in err
        ? Number((err as { status?: number }).status)
        : 500;

  const lower = message.toLowerCase();

  if (
    lower.includes("api_key_invalid") ||
    lower.includes("api key not valid") ||
    lower.includes("permission_denied") ||
    rawStatus === 403
  ) {
    return {
      status: 401,
      body: {
        error: isPaidModel
          ? "Permission denied for Nano Banana 3. Please select a billing-enabled API key in Settings > Secrets."
          : "API key is invalid or lacks permission. Please verify GEMINI_API_KEY in Settings > Secrets.",
        code: "PERMISSION_DENIED",
        requiresPaidKey: isPaidModel,
      },
    };
  }

  if (lower.includes("resource_exhausted") || lower.includes("quota") || rawStatus === 429) {
    return {
      status: 429,
      body: {
        error: isPaidModel
          ? "Quota exceeded or paid API key required for Nano Banana 3. Please select a billing-enabled API key in Settings > Secrets."
          : "Rate limit or quota exceeded. Please try again shortly or check your quota in Settings > Secrets.",
        code: "RESOURCE_EXHAUSTED",
        requiresPaidKey: isPaidModel,
      },
    };
  }

  if (
    rawStatus === 502 ||
    rawStatus === 503 ||
    rawStatus === 504 ||
    lower.includes("high demand") ||
    lower.includes("unavailable")
  ) {
    return {
      status: 500,
      body: {
        error:
          message ||
          "Transcription model is temporarily busy. Please try again in a few seconds.",
        code: "UPSTREAM_UNAVAILABLE",
        upstreamStatus: rawStatus,
        requiresPaidKey: false,
      },
    };
  }

  const safeStatus =
    rawStatus >= 400 && rawStatus < 600 && ![403, 502, 503, 504].includes(rawStatus)
      ? rawStatus
      : 500;

  return {
    status: safeStatus,
    body: {
      error: message,
      code:
        typeof err === "object" && err !== null && "code" in err
          ? String((err as { code?: string }).code)
          : "GEMINI_ERROR",
      requiresPaidKey:
        typeof err === "object" && err !== null && "requiresPaidKey" in err
          ? Boolean((err as { requiresPaidKey?: boolean }).requiresPaidKey)
          : false,
    },
  };
}

async function withGeminiRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const status =
        typeof err === "object" && err !== null && "status" in err
          ? Number((err as { status?: number }).status)
          : 0;
      const msg = err instanceof Error ? err.message.toLowerCase() : "";
      const isRetryable =
        status === 429 ||
        status === 500 ||
        status === 502 ||
        status === 503 ||
        status === 504 ||
        msg.includes("high demand") ||
        msg.includes("unavailable");

      if (!isRetryable || attempt === maxRetries) {
        throw err;
      }
      const delayMs = 800 * Math.pow(2, attempt);
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
  throw lastErr;
}

function parseModelJson<T>(rawText: string | undefined, fallback: T): T {
  const trimmed = (rawText ?? "").trim();
  if (!trimmed) return fallback;
  const cleaned = trimmed
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    throw Object.assign(
      new Error("Transcription model returned invalid JSON output. Please retry."),
      { statusCode: 500, code: "INVALID_MODEL_JSON" }
    );
  }
}

function validateUploadSpec(fileName: string, fileSize: number, mimeType: string) {
  const dotIdx = fileName.lastIndexOf(".");
  const ext = dotIdx !== -1 ? fileName.slice(dotIdx).toLowerCase() : "";
  const baseMime = (mimeType || "").split(";")[0].trim().toLowerCase();

  const validExt = ALLOWED_EXTENSIONS.has(ext);
  const validMime = ALLOWED_MIME_TYPES.has(baseMime);

  if (!validExt && !validMime) {
    throw Object.assign(
      new Error("Unsupported video format. Only MP4, WebM, and MOV videos are supported."),
      { statusCode: 400, code: "UNSUPPORTED_FORMAT" }
    );
  }
  if (!Number.isFinite(fileSize) || fileSize <= 0) {
    throw Object.assign(new Error("Video file size must be greater than 0 bytes."), {
      statusCode: 400,
      code: "EMPTY_FILE",
    });
  }
  if (fileSize > MAX_UPLOAD_BYTES) {
    throw Object.assign(
      new Error("Video exceeds the maximum 1 GB (1024 MB) file size limit."),
      { statusCode: 413, code: "LIMIT_FILE_SIZE" }
    );
  }

  const normalizedExt = validExt
    ? ext
    : baseMime === "video/webm"
      ? ".webm"
      : baseMime === "video/quicktime" || baseMime === "video/x-quicktime"
        ? ".mov"
        : ".mp4";
  const normalizedMime =
    normalizedExt === ".webm"
      ? "video/webm"
      : normalizedExt === ".mov"
        ? "video/quicktime"
        : "video/mp4";

  return { ext: normalizedExt, mimeType: normalizedMime };
}

/**
 * Extracts compact 16kHz mono MP3 audio + 160 RMS waveform peaks from a disk-stored
 * video file (up to 1 GB) using ffmpeg streaming without buffering the video in RAM.
 */
async function extractServerAudioAndWaveform(
  videoPath: string,
  jobId: string
): Promise<{ audioPath: string | null; waveformPeaks: number[] }> {
  const audioPath = path.resolve(uploadDir, `${jobId}-audio.mp3`);
  const pcmPath = path.resolve(uploadDir, `${jobId}-peaks.raw`);

  let extractedAudio: string | null = null;
  let waveformPeaks: number[] = [];

  try {
    await execFileAsync(
      "ffmpeg",
      [
        "-nostdin",
        "-loglevel",
        "error",
        "-y",
        "-i",
        videoPath,
        "-vn",
        "-ac",
        "1",
        "-ar",
        "16000",
        "-c:a",
        "libmp3lame",
        "-b:a",
        "48k",
        audioPath,
      ],
      { timeout: 300_000, maxBuffer: 4 * 1024 * 1024 }
    );
    const stat = await fs.promises.stat(audioPath).catch(() => null);
    if (stat && stat.size > 256) {
      extractedAudio = audioPath;
    }
  } catch {
    // Video may have no audio track; fall back to transcribing the video file via Files API
    await fs.promises.unlink(audioPath).catch(() => {});
  }

  try {
    const sourceForPeaks = extractedAudio || videoPath;
    await execFileAsync(
      "ffmpeg",
      [
        "-nostdin",
        "-loglevel",
        "error",
        "-y",
        "-i",
        sourceForPeaks,
        "-vn",
        "-ac",
        "1",
        "-ar",
        "400",
        "-f",
        "s16le",
        pcmPath,
      ],
      { timeout: 120_000, maxBuffer: 4 * 1024 * 1024 }
    );
    const rawBuf = await fs.promises.readFile(pcmPath).catch(() => null);
    if (rawBuf && rawBuf.length >= 4) {
      const totalSamples = Math.floor(rawBuf.length / 2);
      const barCount = 160;
      const blockSize = Math.max(1, Math.floor(totalSamples / barCount));
      const rawPeaks: number[] = [];

      for (let i = 0; i < barCount; i++) {
        const start = i * blockSize;
        const end = Math.min(totalSamples, start + blockSize);
        let sumSq = 0;
        let count = 0;
        for (let sIdx = start; sIdx < end; sIdx++) {
          const sample = rawBuf.readInt16LE(sIdx * 2) / 32768;
          sumSq += sample * sample;
          count++;
        }
        rawPeaks.push(count > 0 ? Math.sqrt(sumSq / count) : 0);
      }

      const maxPeak = Math.max(0.01, ...rawPeaks);
      waveformPeaks = rawPeaks.map((p) =>
        Math.max(0.08, Math.min(1, Number((p / maxPeak).toFixed(3))))
      );
    }
  } catch {
    waveformPeaks = [];
  } finally {
    await fs.promises.unlink(pcmPath).catch(() => {});
  }

  return { audioPath: extractedAudio, waveformPeaks };
}

async function getMediaDurationSeconds(filePath: string): Promise<number> {
  try {
    const { stdout } = await execFileAsync(
      "ffprobe",
      [
        "-v",
        "error",
        "-show_entries",
        "format=duration",
        "-of",
        "default=noprint_wrappers=1:nokey=1",
        filePath,
      ],
      { timeout: 30_000 }
    );
    const parsed = Number(stdout.trim());
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

async function splitAudioIntoSegments(
  audioPath: string,
  jobId: string,
  segmentSeconds = 480
): Promise<Array<{ path: string; offsetSeconds: number; durationSeconds: number }>> {
  const segDir = path.resolve(uploadDir, `${jobId}-segs`);
  fs.mkdirSync(segDir, { recursive: true });
  const pattern = path.resolve(segDir, "part-%03d.mp3");

  await execFileAsync(
    "ffmpeg",
    [
      "-nostdin",
      "-loglevel",
      "error",
      "-y",
      "-i",
      audioPath,
      "-f",
      "segment",
      "-segment_time",
      String(segmentSeconds),
      "-c",
      "copy",
      pattern,
    ],
    { timeout: 180_000 }
  );

  const files = (await fs.promises.readdir(segDir))
    .filter((f) => f.endsWith(".mp3"))
    .sort();

  const segments: Array<{
    path: string;
    offsetSeconds: number;
    durationSeconds: number;
  }> = [];
  let cursorOffset = 0;

  for (const name of files) {
    const full = path.resolve(segDir, name);
    const dur = await getMediaDurationSeconds(full);
    segments.push({
      path: full,
      offsetSeconds: cursorOffset,
      durationSeconds: dur,
    });
    cursorOffset += dur;
  }

  return segments;
}

async function runGeminiTranscription(opts: {
  mediaPath: string;
  fileSizeBytes: number;
  mimeType: string;
  language: string;
  pacing: string;
  includeSpeakers: boolean;
  durationHint?: number;
  onProgress?: (pct: number, stage: string) => void;
}) {
  const ai = getAiClient();
  let uploadedRemoteName: string | null = null;

  try {
    let mediaPart;
    const inlineLimitBytes = 12 * 1024 * 1024;

    if (opts.fileSizeBytes <= inlineLimitBytes) {
      opts.onProgress?.(45, "Sending media to Gemini...");
      const buffer = await fs.promises.readFile(opts.mediaPath);
      mediaPart = {
        inlineData: {
          mimeType: opts.mimeType,
          data: buffer.toString("base64"),
        },
      };
    } else {
      opts.onProgress?.(40, "Uploading media to Gemini Files API...");
      const uploaded = await ai.files.upload({
        file: opts.mediaPath,
        config: { mimeType: opts.mimeType },
      });
      uploadedRemoteName = uploaded.name ?? null;

      let fileInfo = uploaded;
      const startPoll = Date.now();
      while (fileInfo.state === "PROCESSING") {
        if (Date.now() - startPoll > 300_000) {
          throw new Error("Media processing timed out on Gemini Files API.");
        }
        opts.onProgress?.(60, "Waiting for media indexing...");
        await new Promise((r) => setTimeout(r, 2000));
        if (!fileInfo.name) break;
        fileInfo = await ai.files.get({ name: fileInfo.name });
      }

      if (fileInfo.state === "FAILED" || !fileInfo.uri) {
        throw new Error("Failed to process uploaded media for transcription.");
      }

      mediaPart = createPartFromUri(
        fileInfo.uri,
        fileInfo.mimeType || opts.mimeType
      );
    }

    const pacingGuide =
      opts.pacing === "short-punchy"
        ? "Create short, punchy 2-5 word caption phrases timed tightly to speech rhythm (ideal for Reels/Shorts/TikTok)."
        : opts.pacing === "verbatim"
          ? "Create complete sentence-level captions preserving full spoken clauses and natural pauses."
          : "Create balanced subtitle cues of 5-10 words each, splitting cleanly at natural phrasing boundaries.";

    const languageInstruction =
      opts.language === "Original (Auto-detect)"
        ? "Transcribe in the original spoken language of the media."
        : `Transcribe and translate the spoken dialogue accurately into ${opts.language}.`;

    const durationNote =
      opts.durationHint && Number.isFinite(opts.durationHint)
        ? `The total duration is approximately ${opts.durationHint.toFixed(2)} seconds. Ensure all startSeconds and endSeconds are strictly within 0 and ${opts.durationHint.toFixed(2)} and never overlap.`
        : "Ensure startSeconds and endSeconds are accurate, monotonically increasing, and never overlap.";

    const speakerNote = opts.includeSpeakers
      ? "Identify distinct speakers (e.g. 'Speaker 1', 'Host', or their name if mentioned) in the speaker field."
      : "Set speaker to an empty string unless multiple distinct speakers are clearly speaking.";

    const mediaDesc = opts.mimeType.startsWith("audio/")
      ? "Analyze this spoken audio track extracted from the video"
      : "Analyze this video's audio track and visual context";

    const promptText = `${mediaDesc} to generate accurate time-synced captions.
${languageInstruction}
${pacingGuide}
${durationNote}
${speakerNote}
IMPORTANT RULES:
- Preserve the exact spoken dialogue verbatim. Never omit, paraphrase, or invent words.
- NEVER wrap any word or phrase in square brackets [ ] or parentheses for sound tags unless strictly spoken.
- For each caption cue, also provide accurate word-level timestamps in the "words" array matching the spoken timing of every word in that cue, and mark genuinely meaningful content words (key nouns, verbs, insights, names, numbers) with isImportant: true (never mark filler stopwords like 'the', 'a', 'is', 'to', 'and', 'of', 'in').`;

    opts.onProgress?.(75, "Transcribing dialogue & word timestamps...");

    const response = await withGeminiRetry(() =>
      ai.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: {
          parts: [mediaPart, { text: promptText }],
        },
        config: {
          systemInstruction:
            "You are a precision podcast and broadcast subtitling engine. Return verbatim spoken dialogue, accurate cue timestamps, and synchronized word-level timestamps in valid JSON matching the requested schema. Never output square brackets around words.",
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              detectedLanguage: {
                type: Type.STRING,
                description: "Primary spoken language detected in the video.",
              },
              summary: {
                type: Type.STRING,
                description: "One-sentence summary of the video content.",
              },
              captions: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    startSeconds: {
                      type: Type.NUMBER,
                      description: "Cue start time in seconds (e.g. 1.25).",
                    },
                    endSeconds: {
                      type: Type.NUMBER,
                      description: "Cue end time in seconds (e.g. 3.80).",
                    },
                    text: {
                      type: Type.STRING,
                      description: "Verbatim spoken caption text without square brackets.",
                    },
                    speaker: {
                      type: Type.STRING,
                      description: "Optional speaker label.",
                    },
                    keywords: {
                      type: Type.ARRAY,
                      items: { type: Type.STRING },
                      description:
                        "1 to 2 important keywords or numbers from this caption cue.",
                    },
                    words: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          word: { type: Type.STRING },
                          startSeconds: { type: Type.NUMBER },
                          endSeconds: { type: Type.NUMBER },
                          isImportant: { type: Type.BOOLEAN },
                        },
                        required: ["word", "startSeconds", "endSeconds"],
                      },
                      description:
                        "Word-level timestamps synchronized to the spoken audio for each word in text.",
                    },
                  },
                  required: ["startSeconds", "endSeconds", "text"],
                },
              },
            },
            required: ["detectedLanguage", "summary", "captions"],
          },
        },
      })
    );

    const parsed = parseModelJson<{
      detectedLanguage?: string;
      summary?: string;
      captions?: Array<{
        startSeconds?: number;
        endSeconds?: number;
        text?: string;
        speaker?: string;
        keywords?: string[];
        words?: Array<{
          word?: string;
          startSeconds?: number;
          endSeconds?: number;
          isImportant?: boolean;
        }>;
      }>;
    }>(response.text, {});

    const stripSquareBrackets = (s: string) => s.replace(/[\[\]]/g, "").trim();

    const captions = Array.isArray(parsed.captions)
      ? parsed.captions
          .map((c, idx) => {
            const start = Math.max(0, Number(c.startSeconds ?? 0));
            const end = Math.max(start + 0.3, Number(c.endSeconds ?? start + 1.5));
            const cleanText = stripSquareBrackets(String(c.text ?? ""));
            const keywords = Array.isArray(c.keywords)
              ? c.keywords
                  .map((k) => stripSquareBrackets(String(k)))
                  .filter(Boolean)
                  .slice(0, 2)
              : [];
            const words = Array.isArray(c.words)
              ? c.words
                  .map((w) => {
                    const wText = stripSquareBrackets(String(w.word ?? ""));
                    const wStart = Math.max(
                      start,
                      Math.min(end, Number(w.startSeconds ?? start))
                    );
                    const wEnd = Math.max(
                      wStart + 0.06,
                      Math.min(end, Number(w.endSeconds ?? wStart + 0.2))
                    );
                    return {
                      word: wText,
                      startSeconds: Number(wStart.toFixed(3)),
                      endSeconds: Number(wEnd.toFixed(3)),
                      isImportant: Boolean(w.isImportant),
                    };
                  })
                  .filter((w) => w.word.length > 0)
              : undefined;

            return {
              id: `cue-${Date.now()}-${idx}`,
              startSeconds: Number(start.toFixed(2)),
              endSeconds: Number(end.toFixed(2)),
              text: cleanText,
              speaker: stripSquareBrackets(String(c.speaker ?? "")),
              keywords,
              words: words && words.length > 0 ? words : undefined,
            };
          })
          .filter((c) => c.text.length > 0)
      : [];

    return {
      detectedLanguage: parsed.detectedLanguage || "Unknown",
      summary: parsed.summary || "",
      captions,
    };
  } finally {
    if (uploadedRemoteName) {
      await ai.files.delete({ name: uploadedRemoteName }).catch(() => {});
    }
  }
}

interface TranscriptionJob {
  jobId: string;
  status: "queued" | "processing" | "completed" | "failed";
  progressPct: number;
  stage: string;
  detectedLanguage?: string;
  summary?: string;
  captions?: unknown[];
  waveformPeaks?: number[];
  error?: string;
  createdAt: number;
}

const transcriptionJobs = new Map<string, TranscriptionJob>();

// Periodic cleanup of completed/failed job entries after 2 hours
setInterval(() => {
  const cutoff = Date.now() - 2 * 60 * 60 * 1000;
  for (const [id, job] of transcriptionJobs.entries()) {
    if (job.createdAt < cutoff) {
      transcriptionJobs.delete(id);
    }
  }
}, 30 * 60 * 1000).unref();

app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    maxUploadBytes: MAX_UPLOAD_BYTES,
    chunkSizeBytes: CHUNK_SIZE_BYTES,
  });
});

// Initialize or resume a chunked upload session up to 1 GB
app.post("/api/uploads/init", async (req, res) => {
  try {
    const { fileName, fileSize, mimeType, fingerprint, existingUploadId } = req.body as {
      fileName?: string;
      fileSize?: number;
      mimeType?: string;
      fingerprint?: string;
      existingUploadId?: string | null;
    };

    if (!fileName || typeof fileName !== "string") {
      res.status(400).json({ error: "fileName is required." });
      return;
    }

    const totalBytes = Number(fileSize);
    const { ext, mimeType: normalizedMime } = validateUploadSpec(
      fileName,
      totalBytes,
      String(mimeType || "")
    );

    if (existingUploadId && UPLOAD_ID_REGEX.test(existingUploadId)) {
      const existing = await readSessionMeta(existingUploadId);
      if (
        existing &&
        existing.fingerprint === String(fingerprint || "") &&
        existing.totalBytes === totalBytes
      ) {
        const stat = await fs.promises.stat(existing.dataPath).catch(() => null);
        const actualBytes = stat ? Math.min(totalBytes, stat.size) : 0;
        if (actualBytes !== existing.uploadedBytes) {
          existing.uploadedBytes = actualBytes;
          await writeSessionMeta(existing);
        }
        res.json({
          uploadId: existing.uploadId,
          chunkSizeBytes: CHUNK_SIZE_BYTES,
          uploadedBytes: existing.uploadedBytes,
          totalBytes: existing.totalBytes,
          resumed: existing.uploadedBytes > 0,
        });
        return;
      }
    }

    const uploadId = crypto.randomBytes(16).toString("hex");
    const dataPath = getConfinedDataPath(uploadId, ext);
    await fs.promises.writeFile(dataPath, Buffer.alloc(0));

    const meta: UploadSessionMeta = {
      uploadId,
      fileName: fileName.slice(0, 255),
      ext,
      mimeType: normalizedMime,
      totalBytes,
      uploadedBytes: 0,
      fingerprint: String(fingerprint || ""),
      dataPath,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    await writeSessionMeta(meta);

    res.json({
      uploadId,
      chunkSizeBytes: CHUNK_SIZE_BYTES,
      uploadedBytes: 0,
      totalBytes,
      resumed: false,
    });
  } catch (err) {
    const formatted = formatGeminiError(err, false);
    res.status(formatted.status).json(formatted.body);
  }
});

// Query current byte offset for resuming after a network interruption
app.get("/api/uploads/:uploadId/status", async (req, res) => {
  try {
    const meta = await readSessionMeta(req.params.uploadId);
    if (!meta) {
      res.status(404).json({ error: "Upload session not found or expired." });
      return;
    }
    const stat = await fs.promises.stat(meta.dataPath).catch(() => null);
    const actualBytes = stat ? Math.min(meta.totalBytes, stat.size) : 0;
    if (actualBytes !== meta.uploadedBytes) {
      meta.uploadedBytes = actualBytes;
      await writeSessionMeta(meta);
    }
    res.json({
      uploadId: meta.uploadId,
      uploadedBytes: meta.uploadedBytes,
      totalBytes: meta.totalBytes,
      completed: meta.uploadedBytes >= meta.totalBytes,
    });
  } catch (err) {
    const formatted = formatGeminiError(err, false);
    res.status(formatted.status).json(formatted.body);
  }
});

// Receive a binary chunk (<= 16 MB, default 8 MB) and append directly to disk
app.put(
  "/api/uploads/:uploadId/chunk",
  express.raw({ type: "application/octet-stream", limit: "16mb" }),
  async (req, res) => {
    try {
      const meta = await readSessionMeta(req.params.uploadId);
      if (!meta) {
        res.status(404).json({ error: "Upload session not found or expired." });
        return;
      }

      const offset = Number(req.query.offset);
      if (!Number.isInteger(offset) || offset < 0) {
        res.status(400).json({ error: "Invalid chunk offset." });
        return;
      }

      const chunk = req.body;
      if (!Buffer.isBuffer(chunk) || chunk.length === 0) {
        res.status(400).json({ error: "Empty chunk payload." });
        return;
      }

      if (offset + chunk.length > meta.totalBytes) {
        res.status(400).json({ error: "Chunk exceeds declared total file size." });
        return;
      }

      // Idempotent handling if client retries a chunk that already landed on disk
      if (offset + chunk.length <= meta.uploadedBytes) {
        res.json({
          uploadId: meta.uploadId,
          uploadedBytes: meta.uploadedBytes,
          totalBytes: meta.totalBytes,
          completed: meta.uploadedBytes >= meta.totalBytes,
        });
        return;
      }

      if (offset !== meta.uploadedBytes) {
        res.status(409).json({
          error: `Offset mismatch. Expected ${meta.uploadedBytes}, received ${offset}.`,
          uploadedBytes: meta.uploadedBytes,
        });
        return;
      }

      const handle = await fs.promises.open(meta.dataPath, "r+");
      try {
        await handle.write(chunk, 0, chunk.length, offset);
      } finally {
        await handle.close();
      }

      meta.uploadedBytes = offset + chunk.length;
      await writeSessionMeta(meta);

      res.json({
        uploadId: meta.uploadId,
        uploadedBytes: meta.uploadedBytes,
        totalBytes: meta.totalBytes,
        completed: meta.uploadedBytes >= meta.totalBytes,
      });
    } catch (err) {
      const formatted = formatGeminiError(err, false);
      res.status(formatted.status).json(formatted.body);
    }
  }
);

// Start asynchronous transcription from a completed 1 GB chunked upload
app.post("/api/captions/from-upload", async (req, res) => {
  try {
    const { uploadId, language, pacing, includeSpeakers, durationSeconds } =
      req.body as {
        uploadId?: string;
        language?: string;
        pacing?: string;
        includeSpeakers?: boolean;
        durationSeconds?: number;
      };

    if (!uploadId || !UPLOAD_ID_REGEX.test(uploadId)) {
      res.status(400).json({ error: "Valid uploadId is required." });
      return;
    }

    const meta = await readSessionMeta(uploadId);
    if (!meta) {
      res.status(404).json({ error: "Upload session not found or expired." });
      return;
    }
    if (meta.uploadedBytes < meta.totalBytes) {
      res.status(400).json({
        error: `Upload is incomplete (${meta.uploadedBytes} of ${meta.totalBytes} bytes).`,
      });
      return;
    }

    // Verify API key upfront before launching background worker
    getAiClient();

    const jobId = crypto.randomBytes(12).toString("hex");
    const job: TranscriptionJob = {
      jobId,
      status: "processing",
      progressPct: 10,
      stage: "Extracting audio track from video...",
      createdAt: Date.now(),
    };
    transcriptionJobs.set(jobId, job);

    // Run audio extraction + waveform + segmented Gemini transcription asynchronously so HTTP never times out
    void (async () => {
      let extractedAudioPath: string | null = null;
      const segDirPath = path.resolve(uploadDir, `${jobId}-segs`);
      try {
        const { audioPath, waveformPeaks } = await extractServerAudioAndWaveform(
          meta.dataPath,
          jobId
        );
        extractedAudioPath = audioPath;
        job.waveformPeaks = waveformPeaks;

        const mediaPath = audioPath || meta.dataPath;
        const mediaDuration = await getMediaDurationSeconds(mediaPath);

        // For long videos (> 8 min, e.g. 52-minute podcast), split extracted audio into 8-minute segments
        // so word-level JSON never hits model output-token truncation.
        if (audioPath && mediaDuration > 480) {
          job.progressPct = 20;
          job.stage = "Preparing audio segments for long video...";
          const segments = await splitAudioIntoSegments(audioPath, jobId, 480);

          const mergedCaptions: Array<{
            id: string;
            startSeconds: number;
            endSeconds: number;
            text: string;
            speaker: string;
            keywords: string[];
            words?: Array<{
              word: string;
              startSeconds: number;
              endSeconds: number;
              isImportant?: boolean;
            }>;
          }> = [];
          let detectedLanguage = "Unknown";
          let summary = "";

          for (let sIdx = 0; sIdx < segments.length; sIdx++) {
            const seg = segments[sIdx];
            const stat = await fs.promises.stat(seg.path);
            const basePct = 25 + Math.round((sIdx / segments.length) * 70);
            job.progressPct = basePct;
            job.stage = `Transcribing part ${sIdx + 1} of ${segments.length}...`;

            const segResult = await runGeminiTranscription({
              mediaPath: seg.path,
              fileSizeBytes: stat.size,
              mimeType: "audio/mpeg",
              language: String(language || "Original (Auto-detect)"),
              pacing: String(pacing || "balanced"),
              includeSpeakers: Boolean(includeSpeakers),
              durationHint: seg.durationSeconds > 0 ? seg.durationSeconds : undefined,
            });

            if (sIdx === 0) {
              detectedLanguage = segResult.detectedLanguage || detectedLanguage;
              summary = segResult.summary || summary;
            }

            for (const cue of segResult.captions) {
              mergedCaptions.push({
                ...cue,
                id: `cue-${Date.now()}-${sIdx}-${mergedCaptions.length}`,
                startSeconds: Number((cue.startSeconds + seg.offsetSeconds).toFixed(2)),
                endSeconds: Number((cue.endSeconds + seg.offsetSeconds).toFixed(2)),
                words: cue.words?.map((w) => ({
                  ...w,
                  startSeconds: Number((w.startSeconds + seg.offsetSeconds).toFixed(3)),
                  endSeconds: Number((w.endSeconds + seg.offsetSeconds).toFixed(3)),
                })),
              });
            }
          }

          job.status = "completed";
          job.progressPct = 100;
          job.stage = "Captions ready";
          job.detectedLanguage = detectedLanguage;
          job.summary = summary;
          job.captions = mergedCaptions;
        } else {
          const stat = await fs.promises.stat(mediaPath);
          const mediaMime = audioPath ? "audio/mpeg" : meta.mimeType;

          const result = await runGeminiTranscription({
            mediaPath,
            fileSizeBytes: stat.size,
            mimeType: mediaMime,
            language: String(language || "Original (Auto-detect)"),
            pacing: String(pacing || "balanced"),
            includeSpeakers: Boolean(includeSpeakers),
            durationHint:
              durationSeconds && Number.isFinite(Number(durationSeconds))
                ? Number(durationSeconds)
                : mediaDuration > 0
                  ? mediaDuration
                  : undefined,
            onProgress: (pct, stage) => {
              job.progressPct = pct;
              job.stage = stage;
            },
          });

          job.status = "completed";
          job.progressPct = 100;
          job.stage = "Captions ready";
          job.detectedLanguage = result.detectedLanguage;
          job.summary = result.summary;
          job.captions = result.captions;
        }
      } catch (err) {
        const formatted = formatGeminiError(err, false);
        job.status = "failed";
        job.error = formatted.body.error || "Transcription failed.";
        job.stage = "Failed";
      } finally {
        if (extractedAudioPath) {
          await fs.promises.unlink(extractedAudioPath).catch(() => {});
        }
        await fs.promises.rm(segDirPath, { recursive: true, force: true }).catch(() => {});
        await cleanupUploadSession(uploadId);
      }
    })();

    res.json({ jobId, status: job.status });
  } catch (err) {
    const formatted = formatGeminiError(err, false);
    res.status(formatted.status).json(formatted.body);
  }
});

// Poll transcription job progress & results
app.get("/api/captions/jobs/:jobId", (req, res) => {
  const { jobId } = req.params;
  if (!JOB_ID_REGEX.test(jobId)) {
    res.status(400).json({ error: "Invalid job ID." });
    return;
  }
  const job = transcriptionJobs.get(jobId);
  if (!job) {
    res.status(404).json({ error: "Transcription job not found or expired." });
    return;
  }
  res.json(job);
});

// Fast direct endpoint for small clips (<= 10 MB)
app.post("/api/captions/generate", upload.single("video"), async (req, res) => {
  const file = req.file;
  if (!file) {
    res.status(400).json({ error: "No video or audio file uploaded." });
    return;
  }

  try {
    const language = String(req.body?.language || "Original (Auto-detect)");
    const pacing = String(req.body?.pacing || "balanced");
    const includeSpeakers = String(req.body?.includeSpeakers || "false") === "true";
    const durationHint = req.body?.durationSeconds
      ? Number(req.body.durationSeconds)
      : undefined;

    const rawMime = (file.mimetype || "").split(";")[0].trim().toLowerCase();
    const mimeType =
      rawMime.startsWith("video/") || rawMime.startsWith("audio/")
        ? rawMime
        : "video/mp4";

    const result = await runGeminiTranscription({
      mediaPath: file.path,
      fileSizeBytes: file.size,
      mimeType,
      language,
      pacing,
      includeSpeakers,
      durationHint,
    });

    res.json(result);
  } catch (err) {
    const formatted = formatGeminiError(err, false);
    res.status(formatted.status).json(formatted.body);
  } finally {
    await fs.promises.unlink(file.path).catch(() => {});
  }
});

app.post("/api/captions/translate", async (req, res) => {
  try {
    const ai = getAiClient();
    const { captions, targetLanguage } = req.body as {
      captions?: Array<{
        id: string;
        startSeconds: number;
        endSeconds: number;
        text: string;
        speaker?: string;
      }>;
      targetLanguage?: string;
    };

    if (!Array.isArray(captions) || captions.length === 0 || !targetLanguage) {
      res.status(400).json({ error: "Captions and targetLanguage are required." });
      return;
    }

    const response = await withGeminiRetry(() =>
      ai.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: `Translate the following subtitle cues into ${targetLanguage}. Keep the exact same cue IDs and natural concise subtitle phrasing.\n\n${JSON.stringify(
          captions.map((c) => ({ id: c.id, text: c.text }))
        )}`,
        config: {
          systemInstruction:
            "You are a subtitle translator. Translate each caption line naturally while keeping subtitle conciseness and preserving each cue's exact id.",
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                id: { type: Type.STRING },
                text: { type: Type.STRING },
              },
              required: ["id", "text"],
            },
          },
        },
      })
    );

    const translated = parseModelJson<Array<{ id: string; text: string }>>(
      response.text,
      []
    );
    const map = new Map(
      translated.map((item) => [
        item.id,
        String(item.text ?? "").replace(/[\[\]]/g, "").trim(),
      ])
    );

    const updated = captions.map((cue) => ({
      ...cue,
      text: map.get(cue.id) ?? cue.text,
    }));

    res.json({ captions: updated });
  } catch (err) {
    const formatted = formatGeminiError(err, false);
    res.status(formatted.status).json(formatted.body);
  }
});

app.post("/api/layers/generate-svg", async (req, res) => {
  try {
    const imageBetaAi = getImageBetaAiClient();
    const { prompt, aspectRatio } = req.body as {
      prompt?: string;
      aspectRatio?: string;
    };

    if (!prompt || typeof prompt !== "string" || !prompt.trim()) {
      res.status(400).json({ error: "A graphic prompt is required." });
      return;
    }

    const allowedRatios = new Set([
      "1:1",
      "2:3",
      "3:2",
      "3:4",
      "4:3",
      "4:5",
      "5:4",
      "9:16",
      "16:9",
      "21:9",
    ]);
    const safeRatio = aspectRatio && allowedRatios.has(aspectRatio) ? aspectRatio : "16:9";

    const response = await imageBetaAi.models.generateContent({
      model: "gemini-nano-banana-3",
      contents: {
        parts: [
          {
            text: `Create a clean, broadcast-ready video overlay graphic with well-organized named <g> layers and editable <text> elements: ${prompt.trim()}`,
          },
        ],
      },
      config: {
        imageConfig: {
          task: ImageTask.SVG_LAYERING,
          aspectRatio: safeRatio,
        },
        thinkingConfig: {
          thinkingLevel: ThinkingLevel.MEDIUM,
        },
      },
    });

    let svg = "";
    let previewDataUrl: string | null = null;
    let modelNotes = "";

    const parts = response.candidates?.[0]?.content?.parts ?? [];
    for (const part of parts) {
      if (part.thought) continue;
      if (part.inlineData?.data) {
        const mime = part.inlineData.mimeType ?? "";
        if (mime === "image/svg+xml") {
          svg = Buffer.from(part.inlineData.data, "base64").toString("utf-8");
        } else if (mime.startsWith("image/")) {
          previewDataUrl = `data:${mime};base64,${part.inlineData.data}`;
        }
      } else if (part.text) {
        modelNotes += part.text;
      }
    }

    if (!svg) {
      throw new Error(
        "Nano Banana 3 did not return an image/svg+xml layer payload. Please try refining the prompt."
      );
    }

    res.json({ svg, previewDataUrl, notes: modelNotes.trim() });
  } catch (err) {
    const formatted = formatGeminiError(err, true);
    res.status(formatted.status).json(formatted.body);
  }
});

// Guarantee /api/* routes never fall through to Vite or SPA HTML fallback
app.use("/api", (req, res) => {
  res.status(404).json({
    error: `API endpoint not found: ${req.method} ${req.originalUrl}`,
    code: "API_NOT_FOUND",
  });
});

// Express JSON error middleware so Multer / body-parser / middleware errors return JSON, not HTML
app.use(
  (
    err: unknown,
    req: express.Request,
    res: express.Response,
    next: express.NextFunction
  ) => {
    if (res.headersSent) {
      next(err);
      return;
    }

    if (err instanceof multer.MulterError) {
      const status = err.code === "LIMIT_FILE_SIZE" ? 413 : 400;
      const msg =
        err.code === "LIMIT_FILE_SIZE"
          ? "Direct upload limit exceeded. Large videos automatically use chunked resumable upload."
          : `Upload error: ${err.message}`;
      res.status(status).json({ error: msg, code: err.code });
      return;
    }

    if (req.path.startsWith("/api")) {
      const status =
        typeof err === "object" && err !== null && "status" in err
          ? Number((err as { status?: number }).status)
          : 500;
      const message =
        err instanceof Error ? err.message : "Unexpected server API error.";
      res
        .status(status >= 400 && status < 600 ? status : 500)
        .json({ error: message, code: "SERVER_ERROR" });
      return;
    }

    next(err);
  }
);

async function startServer() {
  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), "dist");
    app.use(express.static(distDir));
    app.get("*all", (_req, res) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  }

  const server = app.listen(PORT, "0.0.0.0", () => {
    console.log(`FrameType Studio server listening on http://0.0.0.0:${PORT}`);
  });
  server.requestTimeout = 300_000;
  server.headersTimeout = 305_000;
}

startServer();
