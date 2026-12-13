import type {
  CaptionCue,
  CaptionStyle,
  CaptionWordTiming,
  FillerWordMatch,
} from "../types/studio";

export function stripSquareBrackets(text: string): string {
  return text.replace(/[\[\]]/g, "");
}

export function formatTimestamp(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "00:00.0";
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  const tenths = Math.floor((seconds % 1) * 10);
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${tenths}`;
}

export function parseTimestampInput(value: string, fallback: number): number {
  const cleaned = value.trim();
  if (!cleaned) return fallback;
  if (/^\d+(\.\d+)?$/.test(cleaned)) {
    return Math.max(0, Number(cleaned));
  }
  const parts = cleaned.split(":");
  if (parts.length === 2) {
    const mins = Number(parts[0]);
    const secs = Number(parts[1]);
    if (Number.isFinite(mins) && Number.isFinite(secs)) {
      return Math.max(0, mins * 60 + secs);
    }
  }
  if (parts.length === 3) {
    const hrs = Number(parts[0]);
    const mins = Number(parts[1]);
    const secs = Number(parts[2]);
    if (Number.isFinite(hrs) && Number.isFinite(mins) && Number.isFinite(secs)) {
      return Math.max(0, hrs * 3600 + mins * 60 + secs);
    }
  }
  return fallback;
}

function pad2(n: number): string {
  return String(Math.floor(n)).padStart(2, "0");
}

function pad3(n: number): string {
  return String(Math.floor(n)).padStart(3, "0");
}

function formatSrtTime(seconds: number): string {
  const safe = Math.max(0, seconds);
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = Math.floor(safe % 60);
  const ms = Math.round((safe - Math.floor(safe)) * 1000);
  return `${pad2(h)}:${pad2(m)}:${pad2(s)},${pad3(ms === 1000 ? 999 : ms)}`;
}

function formatVttTime(seconds: number): string {
  const safe = Math.max(0, seconds);
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = Math.floor(safe % 60);
  const ms = Math.round((safe - Math.floor(safe)) * 1000);
  return `${pad2(h)}:${pad2(m)}:${pad2(s)}.${pad3(ms === 1000 ? 999 : ms)}`;
}

export function buildSrtContent(cues: CaptionCue[], includeSpeaker = false): string {
  return cues
    .map((cue, index) => {
      const prefix = includeSpeaker && cue.speaker ? `${cue.speaker}: ` : "";
      const clean = stripSquareBrackets(cue.text);
      return `${index + 1}\n${formatSrtTime(cue.startSeconds)} --> ${formatSrtTime(
        cue.endSeconds
      )}\n${prefix}${clean}`;
    })
    .join("\n\n");
}

export function buildVttContent(cues: CaptionCue[], includeSpeaker = false): string {
  const body = cues
    .map((cue) => {
      const prefix = includeSpeaker && cue.speaker ? `<v ${cue.speaker}>` : "";
      const clean = stripSquareBrackets(cue.text);
      return `${formatVttTime(cue.startSeconds)} --> ${formatVttTime(
        cue.endSeconds
      )}\n${prefix}${clean}`;
    })
    .join("\n\n");
  return `WEBVTT\n\n${body}`;
}

function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "").trim();
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16),
      parseInt(clean[1] + clean[1], 16),
      parseInt(clean[2] + clean[2], 16),
    ];
  }
  if (clean.length === 6) {
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16),
    ];
  }
  return [255, 255, 255];
}

export function hexToRgba(hex: string, alpha: number): string {
  const [r, g, b] = parseHexRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function interpolateHexColor(fromHex: string, toHex: string, t: number): string {
  const clamped = Math.max(0, Math.min(1, t));
  if (clamped <= 0.001) return fromHex;
  if (clamped >= 0.999) return toHex;
  const [r1, g1, b1] = parseHexRgb(fromHex);
  const [r2, g2, b2] = parseHexRgb(toHex);
  const r = Math.round(r1 + (r2 - r1) * clamped);
  const g = Math.round(g1 + (g2 - g1) * clamped);
  const b = Math.round(b1 + (b2 - b1) * clamped);
  return `rgb(${r}, ${g}, ${b})`;
}

export const SPEAKER_PALETTE_DEFAULTS = [
  "#FFD629",
  "#38BDF8",
  "#34D399",
  "#FB7185",
  "#C084FC",
];

export function getSpeakerHighlightColor(
  speaker: string | undefined,
  style: CaptionStyle,
  allSpeakers?: string[]
): string {
  if (!style.speakerStylesEnabled || !speaker || !speaker.trim()) {
    return style.accentColor;
  }
  const key = speaker.trim();
  if (style.speakerColors && style.speakerColors[key]) {
    return style.speakerColors[key];
  }
  if (allSpeakers && allSpeakers.length > 0) {
    const idx = allSpeakers.indexOf(key);
    if (idx >= 0) {
      return SPEAKER_PALETTE_DEFAULTS[idx % SPEAKER_PALETTE_DEFAULTS.length];
    }
  }
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  return SPEAKER_PALETTE_DEFAULTS[hash % SPEAKER_PALETTE_DEFAULTS.length];
}

export const CAPTION_STYLE_PRESETS: Array<{
  id: string;
  name: string;
  description: string;
  style: Omit<CaptionStyle, "presetId" | "speakerColors">;
}> = [
  {
    id: "gurudev-podcast",
    name: "Gurudev Podcast",
    description: "Smooth word-by-word yellow highlights & gentle pop-in",
    style: {
      fontFamily: "Montserrat",
      fontWeight: 800,
      fontSizePx: 38,
      textColor: "#FFFFFF",
      accentColor: "#FFD629",
      highlightKeywords: true,
      animationEnabled: true,
      animationSpeed: 1.0,
      highlightIntensity: 85,
      speakerStylesEnabled: false,
      outlineThickness: 5,
      backgroundColor: "#000000",
      backgroundOpacity: 0.72,
      backdrop: "outline",
      position: "lower-middle",
      verticalMarginPct: 22,
      uppercase: false,
      showSpeaker: false,
    },
  },
  {
    id: "reels-bold-highlight",
    name: "Bold Yellow Pop",
    description: "Uppercase Shorts & Reels style with strong outline",
    style: {
      fontFamily: "Poppins",
      fontWeight: 900,
      fontSizePx: 40,
      textColor: "#FFFFFF",
      accentColor: "#FFD629",
      highlightKeywords: true,
      animationEnabled: true,
      animationSpeed: 1.15,
      highlightIntensity: 95,
      speakerStylesEnabled: false,
      outlineThickness: 6,
      backgroundColor: "#000000",
      backgroundOpacity: 0.75,
      backdrop: "outline",
      position: "lower-middle",
      verticalMarginPct: 22,
      uppercase: true,
      showSpeaker: false,
    },
  },
  {
    id: "speaker-split",
    name: "Speaker Split",
    description: "Dual-host podcast styling with per-speaker colors",
    style: {
      fontFamily: "Outfit",
      fontWeight: 800,
      fontSizePx: 34,
      textColor: "#FFFFFF",
      accentColor: "#FFD629",
      highlightKeywords: true,
      animationEnabled: true,
      animationSpeed: 1.0,
      highlightIntensity: 90,
      speakerStylesEnabled: true,
      outlineThickness: 4,
      backgroundColor: "#0B1120",
      backgroundOpacity: 0.82,
      backdrop: "box",
      position: "lower-middle",
      verticalMarginPct: 20,
      uppercase: false,
      showSpeaker: true,
    },
  },
  {
    id: "shorts-impact",
    name: "Shorts Impact",
    description: "Tight condensed vertical display for 9:16 clips",
    style: {
      fontFamily: "Oswald",
      fontWeight: 700,
      fontSizePx: 44,
      textColor: "#FFFFFF",
      accentColor: "#FFD629",
      highlightKeywords: true,
      animationEnabled: true,
      animationSpeed: 1.25,
      highlightIntensity: 95,
      speakerStylesEnabled: false,
      outlineThickness: 6,
      backgroundColor: "#000000",
      backgroundOpacity: 0.75,
      backdrop: "outline",
      position: "lower-middle",
      verticalMarginPct: 22,
      uppercase: true,
      showSpeaker: false,
    },
  },
  {
    id: "minimal-zen",
    name: "Minimal Zen",
    description: "Calm, refined subtitle presence for mindful talks",
    style: {
      fontFamily: "Poppins",
      fontWeight: 700,
      fontSizePx: 32,
      textColor: "#FFFFFF",
      accentColor: "#FFD629",
      highlightKeywords: true,
      animationEnabled: true,
      animationSpeed: 0.8,
      highlightIntensity: 65,
      speakerStylesEnabled: false,
      outlineThickness: 3,
      backgroundColor: "#090A0F",
      backgroundOpacity: 0.65,
      backdrop: "scrim",
      position: "lower-middle",
      verticalMarginPct: 20,
      uppercase: false,
      showSpeaker: false,
    },
  },
  {
    id: "cinema-clean",
    name: "Cinema Clean",
    description: "Balanced subtitles on a soft dark gradient scrim",
    style: {
      fontFamily: "Plus Jakarta Sans",
      fontWeight: 800,
      fontSizePx: 28,
      textColor: "#FFFFFF",
      accentColor: "#FFD629",
      highlightKeywords: false,
      animationEnabled: true,
      animationSpeed: 0.9,
      highlightIntensity: 70,
      speakerStylesEnabled: false,
      outlineThickness: 2,
      backgroundColor: "#090A0F",
      backgroundOpacity: 0.78,
      backdrop: "scrim",
      position: "bottom",
      verticalMarginPct: 8,
      uppercase: false,
      showSpeaker: false,
    },
  },
  {
    id: "broadcast-plate",
    name: "Broadcast Plate",
    description: "High-contrast pill-free plate for interviews",
    style: {
      fontFamily: "Outfit",
      fontWeight: 800,
      fontSizePx: 28,
      textColor: "#FFFFFF",
      accentColor: "#FFD629",
      highlightKeywords: true,
      animationEnabled: true,
      animationSpeed: 1.0,
      highlightIntensity: 80,
      speakerStylesEnabled: true,
      outlineThickness: 3,
      backgroundColor: "#0F172A",
      backgroundOpacity: 0.86,
      backdrop: "box",
      position: "bottom",
      verticalMarginPct: 8,
      uppercase: false,
      showSpeaker: true,
    },
  },
];

const STOPWORDS = new Set([
  "a", "an", "and", "are", "as", "at", "be", "been", "being", "but", "by",
  "can", "could", "did", "do", "does", "doing", "done", "for", "from", "get",
  "got", "had", "has", "have", "having", "he", "her", "here", "hers", "him",
  "his", "how", "i", "if", "in", "into", "is", "it", "its", "just", "like",
  "make", "me", "more", "my", "no", "not", "now", "of", "off", "on", "one",
  "or", "our", "out", "over", "really", "so", "some", "such", "than", "that",
  "the", "their", "them", "then", "there", "these", "they", "this", "those",
  "to", "too", "up", "us", "very", "was", "we", "were", "what", "when", "where",
  "which", "who", "will", "with", "would", "you", "your", "youre", "dont",
  "im", "ive", "thats", "weve", "theyre", "cant", "wont", "also", "oh", "um",
  "uh", "yeah", "well", "onto", "upon", "about", "because", "while",
]);

function normalizeTokenWord(word: string): string {
  return word.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function isWordImportantCandidate(
  rawWord: string,
  index: number,
  aiImportant?: boolean,
  cueKeywords?: string[]
): boolean {
  const clean = normalizeTokenWord(rawWord);
  if (!clean) return false;
  if (aiImportant === true) return true;
  if (STOPWORDS.has(clean)) return false;

  if (cueKeywords && cueKeywords.length > 0) {
    const normalizedKw = cueKeywords
      .flatMap((k) => k.split(/\s+/))
      .map(normalizeTokenWord);
    if (normalizedKw.includes(clean)) return true;
  }

  if (/\d/.test(clean)) return true;
  if (index > 0 && /^[A-Z]/.test(rawWord)) return true;
  return clean.length >= 4;
}

function selectStaticImportantWordIndices(
  words: CaptionWordTiming[],
  cueKeywords?: string[]
): Set<number> {
  const selected = new Set<number>();
  if (words.length === 0) return selected;

  const targetCount = words.length <= 4 ? 1 : 2;

  if (cueKeywords && cueKeywords.length > 0) {
    const normalizedKeywords = cueKeywords
      .flatMap((k) => k.split(/\s+/))
      .map(normalizeTokenWord)
      .filter((k) => k.length >= 2 && !STOPWORDS.has(k));

    for (let i = 0; i < words.length && selected.size < targetCount; i++) {
      const clean = normalizeTokenWord(words[i].word);
      if (clean && normalizedKeywords.includes(clean)) {
        selected.add(i);
      }
    }
    if (selected.size > 0) return selected;
  }

  const scored = words.map((w, idx) => {
    const clean = normalizeTokenWord(w.word);
    if (!clean) return { idx, score: -100 };

    let score = 0;
    if (STOPWORDS.has(clean)) {
      score -= 12;
    } else {
      score += Math.min(10, clean.length);
    }
    if (w.isImportant) score += 6;
    if (/\d/.test(clean)) score += 8;
    if (/[!?$%#]/.test(w.word)) score += 4;
    if (idx > 0 && /^[A-Z]/.test(w.word)) score += 3;
    if (idx >= Math.floor(words.length / 2)) score += 1.5;

    return { idx, score };
  });

  scored.sort((a, b) => b.score - a.score);
  for (const item of scored) {
    if (selected.size >= targetCount) break;
    if (item.score > -5 || words.length <= 2) {
      selected.add(item.idx);
    }
  }
  if (selected.size === 0 && scored.length > 0) {
    selected.add(scored[0].idx);
  }
  return selected;
}

export function getCueTimedWords(cue: CaptionCue): CaptionWordTiming[] {
  const start = Math.max(0, cue.startSeconds);
  const end = Math.max(start + 0.25, cue.endSeconds);

  if (cue.words && cue.words.length > 0) {
    const cleaned = cue.words
      .map((w) => ({
        word: stripSquareBrackets(w.word).trim(),
        startSeconds: Math.max(start, Math.min(end, w.startSeconds)),
        endSeconds: Math.max(
          Math.max(start, w.startSeconds) + 0.05,
          Math.min(end, w.endSeconds)
        ),
        isImportant: w.isImportant,
      }))
      .filter((w) => w.word.length > 0);
    if (cleaned.length > 0) return cleaned;
  }

  const rawWords = stripSquareBrackets(cue.text)
    .split(/\s+/)
    .map((w) => w.trim())
    .filter(Boolean);

  if (rawWords.length === 0) return [];

  const weights = rawWords.map((w) =>
    Math.max(2, w.replace(/[^a-zA-Z0-9]/g, "").length)
  );
  const totalWeight = weights.reduce((sum, x) => sum + x, 0) || rawWords.length;
  const duration = end - start;

  let cursor = start;
  return rawWords.map((word, idx) => {
    const segDur = (weights[idx] / totalWeight) * duration;
    const wStart = cursor;
    const wEnd = idx === rawWords.length - 1 ? end : Math.min(end, cursor + segDur);
    cursor = wEnd;
    return {
      word,
      startSeconds: Number(wStart.toFixed(3)),
      endSeconds: Number(Math.max(wStart + 0.05, wEnd).toFixed(3)),
    };
  });
}

// Filler-word detection with manual approval
const SINGLE_FILLERS = new Set([
  "um",
  "uh",
  "er",
  "ah",
  "hmm",
  "erm",
  "basically",
  "actually",
  "literally",
  "like",
]);

const TWO_WORD_FILLERS = new Set([
  "you know",
  "i mean",
  "sort of",
  "kind of",
  "so yeah",
]);

export function detectFillerWords(cues: CaptionCue[]): FillerWordMatch[] {
  const matches: FillerWordMatch[] = [];

  for (const cue of cues) {
    const words = getCueTimedWords(cue);
    let i = 0;
    while (i < words.length) {
      const w1 = normalizeTokenWord(words[i].word);
      const w2 = i + 1 < words.length ? normalizeTokenWord(words[i + 1].word) : "";
      const pair = w2 ? `${w1} ${w2}` : "";

      if (pair && TWO_WORD_FILLERS.has(pair)) {
        matches.push({
          key: `${cue.id}:${i}-${i + 1}`,
          cueId: cue.id,
          startIndex: i,
          endIndex: i + 1,
          phrase: `${words[i].word} ${words[i + 1].word}`.replace(/[,.;:]+$/, ""),
          startSeconds: words[i].startSeconds,
          context: cue.text,
        });
        i += 2;
        continue;
      }

      if (SINGLE_FILLERS.has(w1)) {
        matches.push({
          key: `${cue.id}:${i}-${i}`,
          cueId: cue.id,
          startIndex: i,
          endIndex: i,
          phrase: words[i].word.replace(/[,.;:]+$/, ""),
          startSeconds: words[i].startSeconds,
          context: cue.text,
        });
      }
      i += 1;
    }
  }

  return matches;
}

export function removeFillerMatchesFromCues(
  cues: CaptionCue[],
  approvedMatches: FillerWordMatch[]
): CaptionCue[] {
  if (approvedMatches.length === 0) return cues;
  const byCue = new Map<string, FillerWordMatch[]>();
  for (const m of approvedMatches) {
    const list = byCue.get(m.cueId) ?? [];
    list.push(m);
    byCue.set(m.cueId, list);
  }

  return cues
    .map((cue) => {
      const cueMatches = byCue.get(cue.id);
      if (!cueMatches || cueMatches.length === 0) return cue;

      const words = getCueTimedWords(cue);
      const removeSet = new Set<number>();
      for (const m of cueMatches) {
        for (let idx = m.startIndex; idx <= m.endIndex; idx++) {
          removeSet.add(idx);
        }
      }

      const remaining = words.filter((_, idx) => !removeSet.has(idx));
      if (remaining.length === 0) return null;

      let nextText = remaining.map((w) => w.word).join(" ");
      nextText = nextText
        .replace(/^\s*[,;:\-]+\s*/, "")
        .replace(/\s+([,.!?])/g, "$1")
        .trim();
      if (nextText.length > 0 && /^[a-z]/.test(nextText)) {
        nextText = nextText[0].toUpperCase() + nextText.slice(1);
      }

      return {
        ...cue,
        text: nextText,
        words: remaining,
        keywords: undefined,
      };
    })
    .filter((c): c is CaptionCue => c !== null);
}

export interface AnimatedWordToken {
  text: string;
  color: string;
  highlightAmount: number;
  scale: number;
  isSpeakerPrefix?: boolean;
}

export interface AnimatedCueFrame {
  tokens: AnimatedWordToken[];
  opacity: number;
  cueScale: number;
  translateYPx: number;
  activeAccentColor: string;
}

function clamp01(val: number): number {
  return Math.max(0, Math.min(1, val));
}

function easeOutCubic(t: number): number {
  const c = clamp01(t);
  return 1 - Math.pow(1 - c, 3);
}

function easeInQuad(t: number): number {
  const c = clamp01(t);
  return c * c;
}

export function computeAnimatedCueFrame(
  cue: CaptionCue,
  style: CaptionStyle,
  currentTime: number,
  allSpeakers?: string[]
): AnimatedCueFrame {
  const timedWords = getCueTimedWords(cue);
  const speed = Math.max(0.4, style.animationSpeed || 1.0);
  const intensity = clamp01((style.highlightIntensity ?? 85) / 100);
  const activeAccentColor = getSpeakerHighlightColor(
    cue.speaker,
    style,
    allSpeakers
  );

  let opacity = 1;
  let cueScale = 1;
  let translateYPx = 0;

  if (style.animationEnabled) {
    const cueDur = Math.max(0.25, cue.endSeconds - cue.startSeconds);
    const enterDur = Math.min(0.2 / speed, cueDur * 0.28);
    const exitDur = Math.min(0.14 / speed, cueDur * 0.2);

    const enterP =
      enterDur > 0 ? clamp01((currentTime - cue.startSeconds) / enterDur) : 1;
    const exitP =
      exitDur > 0 ? clamp01((cue.endSeconds - currentTime) / exitDur) : 1;

    const easedIn = easeOutCubic(enterP);
    const easedOut = 1 - easeInQuad(1 - exitP);

    opacity = Math.min(easedIn, easedOut);
    cueScale = 0.94 + 0.06 * easedIn;
    translateYPx = (1 - easedIn) * 6;
  }

  const speakerWords =
    style.showSpeaker && cue.speaker
      ? stripSquareBrackets(`${cue.speaker}:`)
          .split(/\s+/)
          .filter(Boolean)
      : [];

  const tokens: AnimatedWordToken[] = speakerWords.map((w) => ({
    text: style.uppercase ? w.toUpperCase() : w,
    color: style.speakerStylesEnabled ? activeAccentColor : style.textColor,
    highlightAmount: 0,
    scale: 1,
    isSpeakerPrefix: true,
  }));

  if (timedWords.length === 0) {
    return { tokens, opacity, cueScale, translateYPx, activeAccentColor };
  }

  const highlightAmounts = new Array<number>(timedWords.length).fill(0);

  if (style.highlightKeywords && intensity > 0) {
    if (style.animationEnabled) {
      const importantIndices: number[] = [];
      timedWords.forEach((w, idx) => {
        if (w.isImportant === false) return;
        if (isWordImportantCandidate(w.word, idx, w.isImportant, cue.keywords)) {
          importantIndices.push(idx);
        }
      });

      if (importantIndices.length === 0) {
        let longestIdx = 0;
        timedWords.forEach((w, idx) => {
          if (w.word.length >= timedWords[longestIdx].word.length) {
            longestIdx = idx;
          }
        });
        importantIndices.push(longestIdx);
      }

      let activeOrderPos = -1;
      for (let k = 0; k < importantIndices.length; k++) {
        const wIdx = importantIndices[k];
        if (currentTime >= timedWords[wIdx].startSeconds) {
          activeOrderPos = k;
        } else {
          break;
        }
      }

      if (activeOrderPos >= 0) {
        const activeIdx = importantIndices[activeOrderPos];
        const transitionWindow = 0.14 / speed;
        const elapsedSinceWordStart = Math.max(
          0,
          currentTime - timedWords[activeIdx].startSeconds
        );
        const rampIn = easeOutCubic(elapsedSinceWordStart / transitionWindow);
        highlightAmounts[activeIdx] = rampIn;

        if (activeOrderPos > 0) {
          const prevIdx = importantIndices[activeOrderPos - 1];
          const rampOut = Math.max(0, 1 - rampIn);
          highlightAmounts[prevIdx] = rampOut;
        }
      }
    } else {
      const staticIndices = selectStaticImportantWordIndices(
        timedWords,
        cue.keywords
      );
      staticIndices.forEach((idx) => {
        highlightAmounts[idx] = 1;
      });
    }
  }

  timedWords.forEach((w, idx) => {
    const h = highlightAmounts[idx];
    const colorMix = h * (0.35 + 0.65 * intensity);
    const wordColor = interpolateHexColor(
      style.textColor,
      activeAccentColor,
      colorMix
    );
    const wordScale = style.animationEnabled
      ? 1 + h * 0.055 * intensity
      : 1;

    tokens.push({
      text: style.uppercase ? w.word.toUpperCase() : w.word,
      color: wordColor,
      highlightAmount: h,
      scale: wordScale,
    });
  });

  return { tokens, opacity, cueScale, translateYPx, activeAccentColor };
}

export function splitTokensIntoBalancedLines<T extends { text: string }>(
  tokens: T[],
  maxCharsPerLine = 26
): T[][] {
  if (tokens.length === 0) return [];
  const totalChars =
    tokens.reduce((sum, t) => sum + t.text.length, 0) + (tokens.length - 1);

  if (totalChars <= maxCharsPerLine || tokens.length === 1) {
    return [tokens];
  }

  let bestSplit = 1;
  let bestScore = Infinity;
  let running = 0;

  for (let i = 0; i < tokens.length - 1; i++) {
    running += tokens[i].text.length + (i > 0 ? 1 : 0);
    const remaining = totalChars - running - 1;
    let penalty = Math.abs(running - remaining);

    // Smart line breaking: avoid stranding a single tiny word on line 1 or line 2
    if (i === 0 && tokens[0].text.length <= 3 && tokens.length >= 4) {
      penalty += 12;
    }
    if (
      i === tokens.length - 2 &&
      tokens[tokens.length - 1].text.length <= 3 &&
      tokens.length >= 4
    ) {
      penalty += 12;
    }

    if (penalty < bestScore) {
      bestScore = penalty;
      bestSplit = i + 1;
    }
  }

  return [tokens.slice(0, bestSplit), tokens.slice(bestSplit)];
}

function wrapTokensToMaxTwoLines(
  ctx: CanvasRenderingContext2D,
  tokens: AnimatedWordToken[],
  maxWidth: number
): AnimatedWordToken[][] {
  if (tokens.length === 0) return [];

  const greedy: AnimatedWordToken[][] = [];
  let current: AnimatedWordToken[] = [tokens[0]];

  for (let i = 1; i < tokens.length; i++) {
    const testStr = [...current, tokens[i]].map((t) => t.text).join(" ");
    if (ctx.measureText(testStr).width <= maxWidth) {
      current.push(tokens[i]);
    } else {
      greedy.push(current);
      current = [tokens[i]];
    }
  }
  greedy.push(current);

  if (greedy.length <= 2) {
    return greedy;
  }

  return splitTokensIntoBalancedLines(tokens, 0);
}

export function drawCaptionOnCanvas(
  ctx: CanvasRenderingContext2D,
  canvasWidth: number,
  canvasHeight: number,
  cue: CaptionCue,
  style: CaptionStyle,
  currentTime: number = cue.startSeconds + 0.5,
  allSpeakers?: string[]
): void {
  const frame = computeAnimatedCueFrame(cue, style, currentTime, allSpeakers);
  if (frame.tokens.length === 0 || frame.opacity <= 0.01) return;

  // Scale font cleanly for both 16:9 (1280x720) and 9:16 (1080x1920)
  const refBasis = Math.min(canvasHeight, canvasWidth * 1.35);
  const scaleFactor = refBasis / 720;
  let fontSize = Math.max(16, Math.round(style.fontSizePx * scaleFactor));
  const maxTextWidth = canvasWidth * 0.84;
  const fontWeight = style.fontWeight || 800;

  ctx.save();
  ctx.font = `${fontWeight} ${fontSize}px "${style.fontFamily}", sans-serif`;

  const lines = wrapTokensToMaxTwoLines(ctx, frame.tokens, maxTextWidth);
  if (lines.length === 0) {
    ctx.restore();
    return;
  }

  const widestRaw = Math.max(
    ...lines.map((line) =>
      ctx.measureText(line.map((t) => t.text).join(" ")).width
    )
  );
  if (widestRaw > maxTextWidth) {
    const shrinkRatio = maxTextWidth / widestRaw;
    fontSize = Math.max(14, Math.floor(fontSize * shrinkRatio));
    ctx.font = `${fontWeight} ${fontSize}px "${style.fontFamily}", sans-serif`;
  }

  const lineHeight = Math.round(fontSize * 1.26);
  const totalTextHeight = lines.length * lineHeight;
  const marginPx = (style.verticalMarginPct / 100) * canvasHeight;

  let blockTopY = 0;
  if (style.position === "top") {
    blockTopY = marginPx;
  } else if (style.position === "middle") {
    blockTopY = (canvasHeight - totalTextHeight) / 2;
  } else if (style.position === "lower-middle") {
    blockTopY = canvasHeight - canvasHeight * 0.22 - totalTextHeight;
  } else {
    blockTopY = canvasHeight - marginPx - totalTextHeight;
  }

  const blockCenterX = canvasWidth / 2;
  const blockCenterY = blockTopY + totalTextHeight / 2;

  ctx.globalAlpha = frame.opacity;
  ctx.translate(blockCenterX, blockCenterY + frame.translateYPx * scaleFactor);
  ctx.scale(frame.cueScale, frame.cueScale);
  ctx.translate(-blockCenterX, -blockCenterY);

  if (
    style.backdrop === "scrim" &&
    (style.position === "bottom" || style.position === "lower-middle")
  ) {
    const scrimHeight = Math.min(
      canvasHeight * 0.45,
      totalTextHeight + marginPx * 1.8
    );
    const grad = ctx.createLinearGradient(
      0,
      canvasHeight - scrimHeight,
      0,
      canvasHeight
    );
    grad.addColorStop(0, "rgba(0,0,0,0)");
    grad.addColorStop(1, hexToRgba(style.backgroundColor, style.backgroundOpacity));
    ctx.fillStyle = grad;
    ctx.fillRect(0, canvasHeight - scrimHeight, canvasWidth, scrimHeight);
  } else if (style.backdrop === "box") {
    const padX = Math.round(fontSize * 0.55);
    const padY = Math.round(fontSize * 0.34);
    const widest = Math.max(
      ...lines.map((line) =>
        ctx.measureText(line.map((t) => t.text).join(" ")).width
      )
    );
    const boxW = Math.min(canvasWidth * 0.92, widest + padX * 2);
    const boxH = totalTextHeight + padY * 2;
    const boxX = (canvasWidth - boxW) / 2;
    const boxY = blockTopY - padY;
    const radius = Math.round(10 * scaleFactor);

    ctx.fillStyle = hexToRgba(style.backgroundColor, style.backgroundOpacity);
    ctx.beginPath();
    ctx.roundRect(boxX, boxY, boxW, boxH, radius);
    ctx.fill();
  }

  const spaceWidth = ctx.measureText(" ").width;
  const strokePx = Math.max(0, style.outlineThickness * scaleFactor);
  const intensity = clamp01((style.highlightIntensity ?? 85) / 100);

  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  ctx.miterLimit = 2;

  lines.forEach((lineTokens, lineIdx) => {
    const y = blockTopY + lineIdx * lineHeight + lineHeight / 2;
    const wordWidths = lineTokens.map((t) => ctx.measureText(t.text).width);
    const totalLineWidth =
      wordWidths.reduce((sum, w) => sum + w, 0) +
      Math.max(0, lineTokens.length - 1) * spaceWidth;

    let cursorX = (canvasWidth - totalLineWidth) / 2;

    lineTokens.forEach((token, tokenIdx) => {
      const wCenterX = cursorX + wordWidths[tokenIdx] / 2;

      ctx.save();
      if (token.scale !== 1) {
        ctx.translate(wCenterX, y);
        ctx.scale(token.scale, token.scale);
        ctx.translate(-wCenterX, -y);
      }

      if (token.highlightAmount > 0.1 && intensity > 0.1) {
        ctx.shadowColor = hexToRgba(
          frame.activeAccentColor,
          0.28 * token.highlightAmount * intensity
        );
        ctx.shadowBlur = Math.round(12 * scaleFactor);
        ctx.shadowOffsetX = 0;
        ctx.shadowOffsetY = 0;
      } else {
        ctx.shadowColor = "rgba(0, 0, 0, 0.72)";
        ctx.shadowBlur = Math.round(6 * scaleFactor);
        ctx.shadowOffsetX = 0;
        ctx.shadowOffsetY = Math.round(3 * scaleFactor);
      }

      if (strokePx > 0) {
        ctx.strokeStyle = "#000000";
        ctx.lineWidth = strokePx * 2;
        ctx.strokeText(token.text, cursorX, y);
      }

      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;
      ctx.fillStyle = token.color;
      ctx.fillText(token.text, cursorX, y);
      ctx.restore();

      cursorX += wordWidths[tokenIdx] + spaceWidth;
    });
  });

  ctx.restore();
}
