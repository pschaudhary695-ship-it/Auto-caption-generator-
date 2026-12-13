import { ApiResponseError, parseApiJsonResponse } from "./api";

export const MAX_VIDEO_SIZE_BYTES = 1024 * 1024 * 1024; // 1 GB (1024 MB)
export const DIRECT_UPLOAD_THRESHOLD_BYTES = 10 * 1024 * 1024; // 10 MB
export const CHUNK_SIZE_BYTES = 8 * 1024 * 1024; // 8 MB chunks (safely below 32 MB proxy cap)

const RESUMABLE_SESSION_KEY = "frametype_resumable_uploads_v1";

const ALLOWED_EXTENSIONS = new Set([".mp4", ".webm", ".mov"]);
const ALLOWED_MIME_TYPES = new Set([
  "video/mp4",
  "video/webm",
  "video/quicktime",
  "video/x-quicktime",
  "application/mp4",
  "video/mp4v-es",
]);

export function formatBytesCompact(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 MB";
  const mb = bytes / (1024 * 1024);
  if (mb >= 1024) {
    return `${(mb / 1024).toFixed(2)} GB`;
  }
  return `${mb.toFixed(1)} MB`;
}

export function getVideoExtension(fileName: string): string {
  const dotIdx = fileName.lastIndexOf(".");
  if (dotIdx === -1) return "";
  return fileName.slice(dotIdx).toLowerCase();
}

export function validateVideoFile(file: File): string | null {
  const ext = getVideoExtension(file.name);
  const baseMime = (file.type || "").split(";")[0].trim().toLowerCase();

  const hasAllowedExt = ALLOWED_EXTENSIONS.has(ext);
  const hasAllowedMime = baseMime ? ALLOWED_MIME_TYPES.has(baseMime) : false;

  if (!hasAllowedExt && !hasAllowedMime) {
    return `Unsupported video format (${file.name}). Please upload an MP4, WebM, or MOV video.`;
  }
  if (file.size <= 0) {
    return "The selected video file is empty (0 bytes).";
  }
  if (file.size > MAX_VIDEO_SIZE_BYTES) {
    return `File size (${formatBytesCompact(
      file.size
    )}) exceeds the 1 GB (1024 MB) maximum limit.`;
  }
  return null;
}

export function getFileFingerprint(file: File): string {
  return `${file.name}:${file.size}:${file.lastModified}`;
}

function loadSavedUploadMap(): Record<string, string> {
  try {
    const raw = localStorage.getItem(RESUMABLE_SESSION_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return typeof parsed === "object" && parsed !== null ? parsed : {};
  } catch {
    return {};
  }
}

function saveUploadIdForFingerprint(fingerprint: string, uploadId: string | null) {
  try {
    const map = loadSavedUploadMap();
    if (uploadId) {
      map[fingerprint] = uploadId;
    } else {
      delete map[fingerprint];
    }
    localStorage.setItem(RESUMABLE_SESSION_KEY, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

export function getSavedUploadId(file: File): string | null {
  const map = loadSavedUploadMap();
  return map[getFileFingerprint(file)] || null;
}

export function clearSavedUploadId(file: File): void {
  saveUploadIdForFingerprint(getFileFingerprint(file), null);
}

export class UploadInterruptedError extends Error {
  canResume: boolean;
  uploadedBytes: number;
  isPaused: boolean;

  constructor(
    message: string,
    opts: { canResume: boolean; uploadedBytes: number; isPaused?: boolean }
  ) {
    super(message);
    this.name = "UploadInterruptedError";
    this.canResume = opts.canResume;
    this.uploadedBytes = opts.uploadedBytes;
    this.isPaused = Boolean(opts.isPaused);
  }
}

interface UploadInitResponse {
  uploadId: string;
  chunkSizeBytes: number;
  uploadedBytes: number;
  totalBytes: number;
  resumed: boolean;
}

interface UploadStatusResponse {
  uploadId: string;
  uploadedBytes: number;
  totalBytes: number;
  completed: boolean;
}

function sendChunkXhr(
  url: string,
  chunk: Blob,
  onByteProgress: (loadedInChunk: number) => void,
  signal: AbortSignal
): Promise<UploadStatusResponse> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException("Upload paused", "AbortError"));
      return;
    }

    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url, true);
    xhr.setRequestHeader("Content-Type", "application/octet-stream");
    xhr.timeout = 120_000;

    const onAbort = () => {
      xhr.abort();
      reject(new DOMException("Upload paused", "AbortError"));
    };
    signal.addEventListener("abort", onAbort, { once: true });

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable) {
        onByteProgress(ev.loaded);
      }
    };

    xhr.onload = () => {
      signal.removeEventListener("abort", onAbort);
      const ct = (xhr.getResponseHeader("content-type") || "").toLowerCase();
      const raw = xhr.responseText || "";

      if (
        xhr.status === 502 ||
        xhr.status === 503 ||
        xhr.status === 504 ||
        raw.trimStart().startsWith("<")
      ) {
        reject(
          new ApiResponseError(
            `Gateway/server interruption during chunk upload (HTTP ${xhr.status}).`,
            { status: xhr.status, isHtml: true, isTransient: true }
          )
        );
        return;
      }

      if (!ct.includes("application/json")) {
        reject(
          new ApiResponseError(
            `Unexpected server response during upload (HTTP ${xhr.status}).`,
            { status: xhr.status, isTransient: xhr.status >= 500 }
          )
        );
        return;
      }

      try {
        const parsed = JSON.parse(raw) as UploadStatusResponse & { error?: string };
        if (xhr.status < 200 || xhr.status >= 300) {
          reject(
            new ApiResponseError(
              parsed.error || `Chunk upload failed (HTTP ${xhr.status}).`,
              { status: xhr.status, isTransient: xhr.status >= 500 }
            )
          );
          return;
        }
        resolve(parsed);
      } catch {
        reject(
          new ApiResponseError("Invalid JSON response during chunk upload.", {
            status: xhr.status,
            isTransient: false,
          })
        );
      }
    };

    xhr.onerror = () => {
      signal.removeEventListener("abort", onAbort);
      reject(
        new ApiResponseError("Network connection interrupted during upload.", {
          status: 0,
          isTransient: true,
        })
      );
    };

    xhr.ontimeout = () => {
      signal.removeEventListener("abort", onAbort);
      reject(
        new ApiResponseError("Chunk upload timed out.", {
          status: 408,
          isTransient: true,
        })
      );
    };

    xhr.send(chunk);
  });
}

export async function uploadVideoResumably(
  file: File,
  opts: {
    onProgress: (info: {
      percent: number;
      uploadedBytes: number;
      totalBytes: number;
      stageLabel: string;
    }) => void;
    signal: AbortSignal;
  }
): Promise<{ uploadId: string }> {
  const fingerprint = getFileFingerprint(file);
  const existingUploadId = getSavedUploadId(file);
  const baseMime = (file.type || "").split(";")[0].trim().toLowerCase();

  const initRes = await fetch("/api/uploads/init", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      fileName: file.name,
      fileSize: file.size,
      mimeType: baseMime || "video/mp4",
      fingerprint,
      existingUploadId,
    }),
    signal: opts.signal,
  });

  const session = await parseApiJsonResponse<UploadInitResponse>(initRes);
  saveUploadIdForFingerprint(fingerprint, session.uploadId);

  const chunkSize = session.chunkSizeBytes || CHUNK_SIZE_BYTES;
  let offset = Math.max(0, Math.min(file.size, session.uploadedBytes));

  opts.onProgress({
    percent: file.size > 0 ? Math.round((offset / file.size) * 100) : 0,
    uploadedBytes: offset,
    totalBytes: file.size,
    stageLabel:
      offset > 0
        ? `Resuming upload from ${formatBytesCompact(offset)}...`
        : "Uploading video in chunks...",
  });

  while (offset < file.size) {
    if (opts.signal.aborted) {
      throw new UploadInterruptedError(
        `Upload paused at ${Math.round((offset / file.size) * 100)}%. Click Resume Upload to continue.`,
        { canResume: true, uploadedBytes: offset, isPaused: true }
      );
    }

    const end = Math.min(file.size, offset + chunkSize);
    // file.slice creates a zero-copy Blob reference without loading the 1 GB file into memory
    const chunkBlob = file.slice(offset, end);

    let chunkUploaded = false;
    let lastError: unknown = null;

    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const res = await sendChunkXhr(
          `/api/uploads/${session.uploadId}/chunk?offset=${offset}`,
          chunkBlob,
          (loadedInChunk) => {
            const currentBytes = Math.min(file.size, offset + loadedInChunk);
            opts.onProgress({
              percent: Math.min(99, Math.round((currentBytes / file.size) * 100)),
              uploadedBytes: currentBytes,
              totalBytes: file.size,
              stageLabel: "Uploading video chunks...",
            });
          },
          opts.signal
        );

        offset = res.uploadedBytes;
        chunkUploaded = true;
        opts.onProgress({
          percent: Math.round((offset / file.size) * 100),
          uploadedBytes: offset,
          totalBytes: file.size,
          stageLabel:
            offset >= file.size ? "Upload complete" : "Uploading video chunks...",
        });
        break;
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          throw new UploadInterruptedError(
            `Upload paused at ${Math.round((offset / file.size) * 100)}%. Click Resume Upload to continue.`,
            { canResume: true, uploadedBytes: offset, isPaused: true }
          );
        }

        lastError = err;
        const isTransient =
          err instanceof ApiResponseError ? err.isTransient : true;
        if (!isTransient) {
          throw err;
        }

        // Sync actual uploaded byte offset from server before retrying
        await new Promise((r) => setTimeout(r, 1000 * Math.pow(2, attempt)));
        try {
          const statusRes = await fetch(
            `/api/uploads/${session.uploadId}/status`,
            { signal: opts.signal }
          );
          if (statusRes.ok) {
            const statusData =
              await parseApiJsonResponse<UploadStatusResponse>(statusRes);
            offset = statusData.uploadedBytes;
            if (offset >= end) {
              chunkUploaded = true;
              break;
            }
          }
        } catch {
          // continue retry loop
        }
      }
    }

    if (!chunkUploaded) {
      const pct = Math.round((offset / file.size) * 100);
      const reason =
        lastError instanceof Error ? lastError.message : "Network connection lost.";
      throw new UploadInterruptedError(
        `${reason} Progress saved at ${pct}% (${formatBytesCompact(
          offset
        )}). Click Resume Upload when connected.`,
        { canResume: true, uploadedBytes: offset }
      );
    }
  }

  return { uploadId: session.uploadId };
}
