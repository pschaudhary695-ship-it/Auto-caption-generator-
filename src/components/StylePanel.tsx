import React from "react";
import type {
  CaptionBackdropStyle,
  CaptionFontFamily,
  CaptionPosition,
  CaptionStyle,
} from "../types/studio";
import {
  CAPTION_STYLE_PRESETS,
  SPEAKER_PALETTE_DEFAULTS,
  getSpeakerHighlightColor,
} from "../utils/subtitles";

interface StylePanelProps {
  style: CaptionStyle;
  speakers: string[];
  onChange: (patch: Partial<CaptionStyle>) => void;
  onApplyPreset: (presetId: string) => void;
}

const FONT_OPTIONS: CaptionFontFamily[] = [
  "Montserrat",
  "Poppins",
  "Outfit",
  "Bricolage Grotesque",
  "Plus Jakarta Sans",
  "Oswald",
];

const WEIGHT_OPTIONS: Array<{ value: 700 | 800 | 900; label: string }> = [
  { value: 800, label: "800 ExtraBold" },
  { value: 900, label: "900 Black" },
  { value: 700, label: "700 Bold" },
];

const POSITION_OPTIONS: Array<{ value: CaptionPosition; label: string }> = [
  { value: "lower-middle", label: "Lower-Mid" },
  { value: "bottom", label: "Bottom" },
  { value: "middle", label: "Middle" },
  { value: "top", label: "Top" },
];

export const StylePanel: React.FC<StylePanelProps> = ({
  style,
  speakers,
  onChange,
  onApplyPreset,
}) => {
  return (
    <div className="flex-1 overflow-y-auto p-4 space-y-6">
      {/* Presets (7 professional presets) */}
      <section>
        <div className="flex items-center justify-between mb-2.5">
          <h3 className="text-xs font-semibold text-slate-300">
            Caption Presets ({CAPTION_STYLE_PRESETS.length})
          </h3>
          <span className="text-[11px] text-slate-500">Saved automatically</span>
        </div>
        <div className="grid grid-cols-2 gap-2">
          {CAPTION_STYLE_PRESETS.map((preset) => {
            const active = style.presetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => onApplyPreset(preset.id)}
                className={`p-2.5 rounded-lg border text-left transition-colors cursor-pointer ${
                  active
                    ? "border-amber-500 bg-amber-500/10"
                    : "border-slate-800 bg-slate-900/50 hover:border-slate-700"
                }`}
              >
                <div className="text-xs font-semibold text-slate-100">
                  {preset.name}
                </div>
                <div className="text-[11px] text-slate-400 mt-0.5 leading-snug">
                  {preset.description}
                </div>
              </button>
            );
          })}
        </div>
      </section>

      <div className="border-t border-slate-800/80" />

      {/* Animation Settings */}
      <section className="space-y-3.5">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-xs font-semibold text-slate-200">
              Podcast Animation
            </h3>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Smooth cue pop-in &amp; word-by-word speech sync
            </p>
          </div>
          <label className="relative inline-flex items-center cursor-pointer shrink-0">
            <input
              type="checkbox"
              checked={style.animationEnabled}
              onChange={(e) =>
                onChange({
                  animationEnabled: e.target.checked,
                  presetId: "custom",
                })
              }
              aria-label="Animation ON or OFF"
              className="sr-only peer"
            />
            <div className="w-9 h-5 bg-slate-800 border border-slate-700 peer-focus:outline-none rounded-full peer peer-checked:bg-amber-500 peer-checked:border-amber-400 after:content-[''] after:absolute after:top-[3px] after:left-[3px] after:bg-slate-200 peer-checked:after:bg-slate-950 after:rounded-full after:h-3.5 after:w-3.5 after:transition-all peer-checked:after:translate-x-4" />
          </label>
        </div>

        <div>
          <div className="flex items-center justify-between text-xs mb-1">
            <span className="text-slate-400">Animation Speed</span>
            <span className="font-mono tabular-nums text-slate-200">
              {style.animationSpeed.toFixed(1)}×
            </span>
          </div>
          <input
            type="range"
            min={0.5}
            max={1.8}
            step={0.1}
            disabled={!style.animationEnabled}
            value={style.animationSpeed}
            onChange={(e) =>
              onChange({
                animationSpeed: Number(e.target.value),
                presetId: "custom",
              })
            }
            className="w-full accent-amber-500 disabled:opacity-40"
          />
        </div>

        <div>
          <div className="flex items-center justify-between text-xs mb-1">
            <span className="text-slate-400">Highlight Intensity</span>
            <span className="font-mono tabular-nums text-slate-200">
              {style.highlightIntensity}%
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={100}
            step={5}
            value={style.highlightIntensity}
            onChange={(e) =>
              onChange({
                highlightIntensity: Number(e.target.value),
                presetId: "custom",
              })
            }
            className="w-full accent-amber-500"
          />
        </div>
      </section>

      <div className="border-t border-slate-800/80" />

      {/* Speaker Identification Styles */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-xs font-semibold text-slate-200">
              Speaker Styles
            </h3>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Assign distinct highlight colors per speaker
            </p>
          </div>
          <label className="relative inline-flex items-center cursor-pointer shrink-0">
            <input
              type="checkbox"
              checked={style.speakerStylesEnabled}
              onChange={(e) =>
                onChange({
                  speakerStylesEnabled: e.target.checked,
                  presetId: "custom",
                })
              }
              aria-label="Enable Speaker Styles"
              className="sr-only peer"
            />
            <div className="w-9 h-5 bg-slate-800 border border-slate-700 peer-focus:outline-none rounded-full peer peer-checked:bg-amber-500 peer-checked:border-amber-400 after:content-[''] after:absolute after:top-[3px] after:left-[3px] after:bg-slate-200 peer-checked:after:bg-slate-950 after:rounded-full after:h-3.5 after:w-3.5 after:transition-all peer-checked:after:translate-x-4" />
          </label>
        </div>

        {style.speakerStylesEnabled && (
          <div className="space-y-2">
            {speakers.length === 0 ? (
              <p className="text-[11px] text-slate-500">
                Enable &ldquo;Detect speakers&rdquo; when captioning or add a
                speaker label to any cue to style speakers individually.
              </p>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                {speakers.map((spk, idx) => {
                  const currentColor =
                    style.speakerColors[spk] ||
                    getSpeakerHighlightColor(spk, style, speakers) ||
                    SPEAKER_PALETTE_DEFAULTS[
                      idx % SPEAKER_PALETTE_DEFAULTS.length
                    ];
                  return (
                    <label
                      key={spk}
                      className="flex items-center justify-between gap-2 bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-1.5 cursor-pointer"
                    >
                      <span className="text-xs text-slate-200 truncate">
                        {spk}
                      </span>
                      <input
                        type="color"
                        value={currentColor}
                        onChange={(e) =>
                          onChange({
                            speakerColors: {
                              ...style.speakerColors,
                              [spk]: e.target.value,
                            },
                            presetId: "custom",
                          })
                        }
                        className="w-5 h-5 rounded bg-transparent border-0 cursor-pointer shrink-0"
                      />
                    </label>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </section>

      <div className="border-t border-slate-800/80" />

      {/* Keyword Highlighting & Colors */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-xs font-semibold text-slate-200">
              Highlight Keywords
            </h3>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Emphasize important spoken words in highlight color
            </p>
          </div>
          <label className="relative inline-flex items-center cursor-pointer shrink-0">
            <input
              type="checkbox"
              checked={style.highlightKeywords}
              onChange={(e) =>
                onChange({
                  highlightKeywords: e.target.checked,
                  presetId: "custom",
                })
              }
              aria-label="Highlight Keywords"
              className="sr-only peer"
            />
            <div className="w-9 h-5 bg-slate-800 border border-slate-700 peer-focus:outline-none rounded-full peer peer-checked:bg-amber-500 peer-checked:border-amber-400 after:content-[''] after:absolute after:top-[3px] after:left-[3px] after:bg-slate-200 peer-checked:after:bg-slate-950 after:rounded-full after:h-3.5 after:w-3.5 after:transition-all peer-checked:after:translate-x-4" />
          </label>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs text-slate-400 mb-1">
              Text Color
            </label>
            <div className="flex items-center gap-2 bg-slate-900 border border-slate-800 rounded-lg px-2 py-1.5">
              <input
                type="color"
                value={style.textColor}
                onChange={(e) =>
                  onChange({ textColor: e.target.value, presetId: "custom" })
                }
                aria-label="Text Color"
                className="w-6 h-6 rounded bg-transparent border-0 cursor-pointer"
              />
              <span className="font-mono text-xs text-slate-300 uppercase">
                {style.textColor}
              </span>
            </div>
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1">
              Highlight Color
            </label>
            <div className="flex items-center gap-2 bg-slate-900 border border-slate-800 rounded-lg px-2 py-1.5">
              <input
                type="color"
                value={style.accentColor}
                onChange={(e) =>
                  onChange({ accentColor: e.target.value, presetId: "custom" })
                }
                aria-label="Highlight Color"
                className="w-6 h-6 rounded bg-transparent border-0 cursor-pointer"
              />
              <span className="font-mono text-xs text-slate-300 uppercase">
                {style.accentColor}
              </span>
            </div>
          </div>
        </div>
      </section>

      <div className="border-t border-slate-800/80" />

      {/* Typography */}
      <section className="space-y-3.5">
        <h3 className="text-xs font-semibold text-slate-300">Typography</h3>

        <div>
          <label className="block text-xs text-slate-400 mb-1">Font Family</label>
          <select
            value={style.fontFamily}
            onChange={(e) =>
              onChange({
                fontFamily: e.target.value as CaptionFontFamily,
                presetId: "custom",
              })
            }
            className="w-full h-9 px-2.5 text-xs bg-slate-900 border border-slate-700/80 rounded-lg text-slate-100 focus:outline-none focus:border-amber-500"
          >
            {FONT_OPTIONS.map((font) => (
              <option key={font} value={font}>
                {font}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs text-slate-400 mb-1.5">
            Font Weight
          </label>
          <div className="grid grid-cols-3 gap-1 p-1 bg-slate-900 rounded-lg border border-slate-800">
            {WEIGHT_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() =>
                  onChange({ fontWeight: opt.value, presetId: "custom" })
                }
                className={`py-1.5 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  style.fontWeight === opt.value
                    ? "bg-slate-800 text-slate-50"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between text-xs mb-1">
            <span className="text-slate-400">Font Size</span>
            <span className="font-mono tabular-nums text-slate-200">
              {style.fontSizePx}px
            </span>
          </div>
          <input
            type="range"
            min={20}
            max={56}
            value={style.fontSizePx}
            onChange={(e) =>
              onChange({
                fontSizePx: Number(e.target.value),
                presetId: "custom",
              })
            }
            className="w-full accent-amber-500"
          />
        </div>

        <div>
          <div className="flex items-center justify-between text-xs mb-1">
            <span className="text-slate-400">Outline Thickness</span>
            <span className="font-mono tabular-nums text-slate-200">
              {style.outlineThickness}px
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={10}
            step={1}
            value={style.outlineThickness}
            onChange={(e) =>
              onChange({
                outlineThickness: Number(e.target.value),
                presetId: "custom",
              })
            }
            className="w-full accent-amber-500"
          />
        </div>

        <div className="flex items-center justify-between gap-4 pt-1">
          <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={style.uppercase}
              onChange={(e) =>
                onChange({ uppercase: e.target.checked, presetId: "custom" })
              }
              className="rounded border-slate-600 bg-slate-900 text-amber-500"
            />
            Uppercase text
          </label>

          <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={style.showSpeaker}
              onChange={(e) =>
                onChange({ showSpeaker: e.target.checked, presetId: "custom" })
              }
              className="rounded border-slate-600 bg-slate-900 text-amber-500"
            />
            Show speaker prefix
          </label>
        </div>
      </section>

      <div className="border-t border-slate-800/80" />

      {/* Backdrop & Position */}
      <section className="space-y-3.5">
        <h3 className="text-xs font-semibold text-slate-300">
          Position &amp; Backdrop
        </h3>

        <div>
          <label className="block text-xs text-slate-400 mb-1.5">
            Caption Position
          </label>
          <div className="grid grid-cols-4 gap-1 p-1 bg-slate-900 rounded-lg border border-slate-800">
            {POSITION_OPTIONS.map((pos) => (
              <button
                key={pos.value}
                type="button"
                onClick={() =>
                  onChange({ position: pos.value, presetId: "custom" })
                }
                className={`py-1.5 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  style.position === pos.value
                    ? "bg-slate-800 text-slate-50"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                {pos.label}
              </button>
            ))}
          </div>
        </div>

        {(style.position === "bottom" || style.position === "top") && (
          <div>
            <div className="flex items-center justify-between text-xs mb-1">
              <span className="text-slate-400">Edge Margin</span>
              <span className="font-mono tabular-nums text-slate-200">
                {style.verticalMarginPct}%
              </span>
            </div>
            <input
              type="range"
              min={4}
              max={28}
              value={style.verticalMarginPct}
              onChange={(e) =>
                onChange({
                  verticalMarginPct: Number(e.target.value),
                  presetId: "custom",
                })
              }
              className="w-full accent-amber-500"
            />
          </div>
        )}

        <div>
          <label className="block text-xs text-slate-400 mb-1.5">
            Backdrop Style
          </label>
          <div className="grid grid-cols-3 gap-1 p-1 bg-slate-900 rounded-lg border border-slate-800">
            {(["outline", "box", "scrim"] as CaptionBackdropStyle[]).map(
              (mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() =>
                    onChange({ backdrop: mode, presetId: "custom" })
                  }
                  className={`py-1.5 text-xs font-medium rounded-md capitalize transition-colors cursor-pointer ${
                    style.backdrop === mode
                      ? "bg-slate-800 text-slate-50"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {mode}
                </button>
              )
            )}
          </div>
        </div>

        {style.backdrop !== "outline" && (
          <div className="grid grid-cols-2 gap-3 pt-1">
            <div>
              <label className="block text-xs text-slate-400 mb-1">
                Backdrop Color
              </label>
              <div className="flex items-center gap-2 bg-slate-900 border border-slate-800 rounded-lg px-2 py-1.5">
                <input
                  type="color"
                  value={style.backgroundColor}
                  onChange={(e) =>
                    onChange({
                      backgroundColor: e.target.value,
                      presetId: "custom",
                    })
                  }
                  className="w-6 h-6 rounded bg-transparent border-0 cursor-pointer"
                />
                <span className="font-mono text-xs text-slate-300 uppercase">
                  {style.backgroundColor}
                </span>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between text-xs mb-1">
                <span className="text-slate-400">Opacity</span>
                <span className="font-mono tabular-nums text-slate-200">
                  {Math.round(style.backgroundOpacity * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={15}
                max={100}
                value={Math.round(style.backgroundOpacity * 100)}
                onChange={(e) =>
                  onChange({
                    backgroundOpacity: Number(e.target.value) / 100,
                    presetId: "custom",
                  })
                }
                className="w-full accent-amber-500 mt-2"
              />
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
