/**
 * Decodes an uploaded video/audio File in the browser using WebAudio API
 * and computes normalized amplitude bars [0.08 .. 1.0] for the timeline waveform.
 */
export async function extractAudioWaveform(
  file: File,
  barCount = 160
): Promise<number[]> {
  if (typeof window === "undefined") return [];
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;

  if (!AudioCtx) return [];

  const audioCtx = new AudioCtx();
  try {
    const arrayBuffer = await file.arrayBuffer();
    const audioBuffer = await audioCtx.decodeAudioData(arrayBuffer);
    const channelData = audioBuffer.getChannelData(0);
    const totalSamples = channelData.length;
    if (totalSamples === 0) return [];

    const blockSize = Math.max(1, Math.floor(totalSamples / barCount));
    const rawPeaks: number[] = [];

    for (let i = 0; i < barCount; i++) {
      const start = i * blockSize;
      const end = Math.min(totalSamples, start + blockSize);
      let sumSquares = 0;
      const step = Math.max(1, Math.floor((end - start) / 64));
      let samplesRead = 0;
      for (let j = start; j < end; j += step) {
        const s = channelData[j];
        sumSquares += s * s;
        samplesRead++;
      }
      const rms = samplesRead > 0 ? Math.sqrt(sumSquares / samplesRead) : 0;
      rawPeaks.push(rms);
    }

    const maxPeak = Math.max(0.01, ...rawPeaks);
    return rawPeaks.map((p) =>
      Math.max(0.08, Math.min(1, Number((p / maxPeak).toFixed(3))))
    );
  } catch {
    // Video may have no audio track or an unsupported codec for decodeAudioData
    return [];
  } finally {
    await audioCtx.close().catch(() => {});
  }
}

function encodeMonoWav16Bit(samples: Float32Array, sampleRate: number): Blob {
  const numSamples = samples.length;
  const dataLength = numSamples * 2;
  const buffer = new ArrayBuffer(44 + dataLength);
  const view = new DataView(buffer);

  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeString(0, "RIFF");
  view.setUint32(4, 36 + dataLength, true);
  writeString(8, "WAVE");
  writeString(12, "fmt ");
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeString(36, "data");
  view.setUint32(40, dataLength, true);

  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }

  return new Blob([buffer], { type: "audio/wav" });
}

/**
 * Extracts a lightweight mono WAV audio file from a large video so uploads
 * stay well under reverse-proxy body limits (32 MB) and transcribe faster.
 */
export async function extractCompactWavFromVideo(
  file: File,
  maxBytes = 22 * 1024 * 1024
): Promise<File | null> {
  if (typeof window === "undefined") return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;

  if (!AudioCtx || typeof OfflineAudioContext === "undefined") return null;

  const audioCtx = new AudioCtx();
  try {
    const arrayBuffer = await file.arrayBuffer();
    const decoded = await audioCtx.decodeAudioData(arrayBuffer);
    if (!decoded || decoded.duration <= 0 || decoded.length === 0) {
      return null;
    }

    // Choose sample rate so total WAV bytes stay under maxBytes
    const maxSamples = Math.floor((maxBytes - 44) / 2);
    const idealRate = Math.floor(maxSamples / decoded.duration);
    const targetRate = Math.max(8000, Math.min(16000, idealRate));
    const targetLength = Math.max(1, Math.ceil(decoded.duration * targetRate));

    const offline = new OfflineAudioContext(1, targetLength, targetRate);
    const source = offline.createBufferSource();
    source.buffer = decoded;
    source.connect(offline.destination);
    source.start(0);

    const rendered = await offline.startRendering();
    const mono = rendered.getChannelData(0);
    const wavBlob = encodeMonoWav16Bit(mono, targetRate);
    if (wavBlob.size > maxBytes) {
      return null;
    }

    const baseName = file.name.replace(/\.[^/.]+$/, "") || "audio";
    return new File([wavBlob], `${baseName}.wav`, { type: "audio/wav" });
  } catch {
    return null;
  } finally {
    await audioCtx.close().catch(() => {});
  }
}

