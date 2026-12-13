export interface CaptionWordTiming {
  word: string;
  startSeconds: number;
  endSeconds: number;
  isImportant?: boolean;
}

export interface CaptionCue {
  id: string;
  startSeconds: number;
  endSeconds: number;
  text: string;
  speaker?: string;
  keywords?: string[];
  words?: CaptionWordTiming[];
}

export type CaptionFontFamily =
  | "Montserrat"
  | "Poppins"
  | "Outfit"
  | "Bricolage Grotesque"
  | "Plus Jakarta Sans"
  | "Oswald";

export type CaptionBackdropStyle = "box" | "scrim" | "outline";
export type CaptionPosition = "lower-middle" | "bottom" | "middle" | "top";

export interface CaptionStyle {
  presetId: string;
  fontFamily: CaptionFontFamily;
  fontWeight: 700 | 800 | 900;
  fontSizePx: number; // Base size at 720p height reference
  textColor: string;
  accentColor: string;
  highlightKeywords: boolean;
  animationEnabled: boolean;
  animationSpeed: number; // 0.5 to 1.8
  highlightIntensity: number; // 0 to 100
  speakerStylesEnabled: boolean;
  speakerColors: Record<string, string>;
  outlineThickness: number; // 0 to 10 at 720p reference
  backgroundColor: string;
  backgroundOpacity: number; // 0 to 1
  backdrop: CaptionBackdropStyle;
  position: CaptionPosition;
  verticalMarginPct: number; // 4 to 30
  uppercase: boolean;
  showSpeaker: boolean;
}

export type ExportAspectMode = "original" | "shorts-9-16";
export type ExportQuality = "standard" | "high" | "ultra";
export type ExportFps = 24 | 30 | 60;

export interface ExportSettings {
  aspectMode: ExportAspectMode;
  quality: ExportQuality;
  fps: ExportFps;
}

export interface FillerWordMatch {
  key: string;
  cueId: string;
  startIndex: number;
  endIndex: number; // inclusive
  phrase: string;
  startSeconds: number;
  context: string;
}

export interface VideoMetadata {
  name: string;
  sizeBytes: number;
  mimeType: string;
  durationSeconds: number;
  width: number;
  height: number;
}

export interface SvgLayerNode {
  index: number;
  id: string;
  label: string;
  visible: boolean;
  elementCount: number;
}

export interface SvgTextNode {
  index: number;
  id: string;
  text: string;
  layerLabel: string;
}

export interface SvgColorToken {
  color: string;
  count: number;
}

export type OverlayAnchor =
  | "top-left"
  | "top-right"
  | "bottom-left"
  | "bottom-right"
  | "center";

export interface SvgOverlayConfig {
  enabled: boolean;
  anchor: OverlayAnchor;
  scalePct: number; // 20 to 100
  opacity: number; // 0.1 to 1
}

export type StudioTab = "captions" | "style" | "layers";

export type UploadPhase =
  | "idle"
  | "uploading"
  | "paused"
  | "processing"
  | "error";

export interface UploadProgressState {
  phase: UploadPhase;
  percent: number;
  uploadedBytes: number;
  totalBytes: number;
  stageLabel: string;
  canResume: boolean;
}

