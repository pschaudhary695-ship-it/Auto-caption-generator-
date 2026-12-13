import React, { useMemo, useRef, useState } from "react";
import {
  Eye,
  EyeOff,
  ArrowUp,
  ArrowDown,
  Download,
  Wand2,
  Upload,
  Loader2,
  AlertCircle,
  Layers,
} from "lucide-react";
import type { OverlayAnchor, SvgOverlayConfig } from "../types/studio";
import {
  STARTER_SVG_TEMPLATES,
  extractSvgMetadata,
  moveSvgLayer,
  replaceSvgColor,
  sanitizeSvg,
  toggleSvgLayerVisibility,
  updateSvgTextNode,
} from "../utils/svgLayers";

interface LayersPanelProps {
  svgString: string;
  overlayConfig: SvgOverlayConfig;
  isGeneratingSvg: boolean;
  svgError: string | null;
  onUpdateSvg: (nextSvg: string) => void;
  onUpdateOverlayConfig: (patch: Partial<SvgOverlayConfig>) => void;
  onGenerateSvg: (prompt: string, aspectRatio: string) => void;
}

export const LayersPanel: React.FC<LayersPanelProps> = ({
  svgString,
  overlayConfig,
  isGeneratingSvg,
  svgError,
  onUpdateSvg,
  onUpdateOverlayConfig,
  onGenerateSvg,
}) => {
  const [prompt, setPrompt] = useState(
    "Minimalist dark broadcast lower-third nameplate with amber accent stripe and two text lines"
  );
  const [aspectRatio, setAspectRatio] = useState("16:9");
  const svgFileInputRef = useRef<HTMLInputElement | null>(null);

  const parsed = useMemo(() => extractSvgMetadata(svgString), [svgString]);

  const handleExportSvg = () => {
    if (!parsed.sanitizedSvg) return;
    const clean = sanitizeSvg(parsed.sanitizedSvg);
    const blob = new Blob([clean], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "frametype-graphic-layer.svg";
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSvgUpload = async (file: File) => {
    const raw = await file.text();
    const clean = sanitizeSvg(raw);
    if (clean.includes("<svg")) {
      onUpdateSvg(clean);
      onUpdateOverlayConfig({ enabled: true });
    }
  };

  return (
    <div className="flex-1 overflow-y-auto p-4 space-y-5">
      {/* AI Layered SVG Generator (Nano Banana 3) */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold text-slate-200">
            Generate Layered SVG
          </h3>
          <button
            type="button"
            onClick={() => svgFileInputRef.current?.click()}
            className="text-xs text-slate-400 hover:text-slate-100 flex items-center gap-1 cursor-pointer"
          >
            <Upload className="w-3 h-3" />
            Import SVG
          </button>
          <input
            ref={svgFileInputRef}
            type="file"
            accept=".svg,image/svg+xml"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleSvgUpload(f);
            }}
          />
        </div>

        <textarea
          rows={2}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="Describe a lower-third, badge, or title graphic..."
          className="w-full px-2.5 py-2 text-xs bg-slate-900 border border-slate-700/80 rounded-lg text-slate-100 resize-none focus:outline-none focus:border-amber-500"
        />

        <div className="flex items-center gap-2">
          <select
            value={aspectRatio}
            onChange={(e) => setAspectRatio(e.target.value)}
            aria-label="SVG aspect ratio"
            className="h-9 px-2.5 text-xs bg-slate-900 border border-slate-700/80 rounded-lg text-slate-200"
          >
            <option value="16:9">16:9 Wide</option>
            <option value="4:3">4:3 Card</option>
            <option value="1:1">1:1 Badge</option>
            <option value="9:16">9:16 Vertical</option>
          </select>

          <button
            type="button"
            disabled={isGeneratingSvg || !prompt.trim()}
            onClick={() => onGenerateSvg(prompt, aspectRatio)}
            className="flex-1 h-9 px-3 text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-lg transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-40 disabled:pointer-events-none cursor-pointer"
          >
            {isGeneratingSvg ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Generating Layers...
              </>
            ) : (
              <>
                <Wand2 className="w-3.5 h-3.5" />
                Generate with Nano Banana 3
              </>
            )}
          </button>
        </div>

        {svgError && (
          <div className="p-2.5 rounded-lg bg-red-950/50 border border-red-800/70 text-xs text-red-200 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
            <span>{svgError}</span>
          </div>
        )}
      </section>

      {/* Starter Broadcast Templates */}
      <section className="space-y-2">
        <div className="text-xs font-medium text-slate-400">
          Starter Editable Overlays
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          {STARTER_SVG_TEMPLATES.map((tpl) => (
            <button
              key={tpl.id}
              type="button"
              onClick={() => {
                onUpdateSvg(sanitizeSvg(tpl.svg));
                onUpdateOverlayConfig({ enabled: true });
              }}
              className="px-2 py-2 text-[11px] font-medium text-slate-200 bg-slate-900 hover:bg-slate-800 border border-slate-800 hover:border-slate-700 rounded-lg text-center transition-colors cursor-pointer"
            >
              {tpl.name}
            </button>
          ))}
        </div>
      </section>

      <div className="border-t border-slate-800/80" />

      {/* Active SVG Inspector & Editor */}
      {!parsed.sanitizedSvg ? (
        <div className="py-8 text-center text-xs text-slate-500 space-y-2">
          <Layers className="w-6 h-6 mx-auto text-slate-600" />
          <p>
            Select a starter overlay above or generate a layered SVG graphic to
            toggle layers, edit text, restyle colors, and overlay on your video.
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Sanitized Preview + Export */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between">
              <label className="flex items-center gap-2 text-xs font-medium text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={overlayConfig.enabled}
                  onChange={(e) =>
                    onUpdateOverlayConfig({ enabled: e.target.checked })
                  }
                  className="rounded border-slate-600 bg-slate-900 text-amber-500"
                />
                Overlay on Video
              </label>

              <button
                type="button"
                onClick={handleExportSvg}
                className="px-2.5 py-1.5 text-xs font-medium text-slate-100 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-md flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Export .svg
              </button>
            </div>

            <div
              className="w-full min-h-[96px] max-h-36 p-3 rounded-lg border border-slate-800 bg-slate-950 flex items-center justify-center overflow-hidden [&>svg]:max-h-28 [&>svg]:w-auto [&>svg]:max-w-full"
              dangerouslySetInnerHTML={{ __html: parsed.sanitizedSvg }}
            />

            {overlayConfig.enabled && (
              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">
                    Placement
                  </label>
                  <select
                    value={overlayConfig.anchor}
                    onChange={(e) =>
                      onUpdateOverlayConfig({
                        anchor: e.target.value as OverlayAnchor,
                      })
                    }
                    className="w-full h-8 px-2 text-xs bg-slate-900 border border-slate-800 rounded-md text-slate-200"
                  >
                    <option value="top-left">Top Left</option>
                    <option value="top-right">Top Right</option>
                    <option value="bottom-left">Bottom Left</option>
                    <option value="bottom-right">Bottom Right</option>
                    <option value="center">Center</option>
                  </select>
                </div>
                <div>
                  <div className="flex items-center justify-between text-[11px] mb-1">
                    <span className="text-slate-400">Scale</span>
                    <span className="font-mono tabular-nums text-slate-300">
                      {overlayConfig.scalePct}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={15}
                    max={85}
                    value={overlayConfig.scalePct}
                    onChange={(e) =>
                      onUpdateOverlayConfig({
                        scalePct: Number(e.target.value),
                      })
                    }
                    className="w-full accent-amber-500 mt-1"
                  />
                </div>
              </div>
            )}
          </section>

          {/* <g> Layers List (Toggle & Rearrange) */}
          {parsed.layers.length > 0 && (
            <section className="space-y-2">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-semibold text-slate-300">
                  Layers ({parsed.layers.length})
                </h4>
                <span className="text-[11px] text-slate-500">
                  Top renders in front
                </span>
              </div>
              <div className="border border-slate-800 rounded-lg divide-y divide-slate-800/80 bg-slate-900/40">
                {[...parsed.layers].reverse().map((layer) => (
                  <div
                    key={`${layer.id}-${layer.index}`}
                    className="px-2.5 py-2 flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <button
                        type="button"
                        aria-label={
                          layer.visible ? "Hide layer" : "Show layer"
                        }
                        onClick={() =>
                          onUpdateSvg(
                            toggleSvgLayerVisibility(
                              parsed.sanitizedSvg,
                              layer.index
                            )
                          )
                        }
                        className="p-1 text-slate-400 hover:text-slate-100 rounded hover:bg-slate-800 cursor-pointer"
                      >
                        {layer.visible ? (
                          <Eye className="w-3.5 h-3.5 text-amber-400" />
                        ) : (
                          <EyeOff className="w-3.5 h-3.5 text-slate-600" />
                        )}
                      </button>
                      <span
                        className={`text-xs truncate ${
                          layer.visible
                            ? "text-slate-200"
                            : "text-slate-500 line-through"
                        }`}
                      >
                        {layer.label}
                      </span>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        title="Bring forward"
                        disabled={layer.index === parsed.layers.length - 1}
                        onClick={() =>
                          onUpdateSvg(
                            moveSvgLayer(
                              parsed.sanitizedSvg,
                              layer.index,
                              "up"
                            )
                          )
                        }
                        className="p-1 text-slate-400 hover:text-slate-100 rounded hover:bg-slate-800 disabled:opacity-25 cursor-pointer"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        title="Send backward"
                        disabled={layer.index === 0}
                        onClick={() =>
                          onUpdateSvg(
                            moveSvgLayer(
                              parsed.sanitizedSvg,
                              layer.index,
                              "down"
                            )
                          )
                        }
                        className="p-1 text-slate-400 hover:text-slate-100 rounded hover:bg-slate-800 disabled:opacity-25 cursor-pointer"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Live <text> Copy Editor */}
          {parsed.texts.length > 0 && (
            <section className="space-y-2">
              <h4 className="text-xs font-semibold text-slate-300">
                Editable Text Copy
              </h4>
              <div className="space-y-2">
                {parsed.texts.map((t) => (
                  <div key={`${t.id}-${t.index}`}>
                    <label className="block text-[11px] text-slate-500 mb-1">
                      {t.layerLabel}
                    </label>
                    <input
                      type="text"
                      value={t.text}
                      onChange={(e) =>
                        onUpdateSvg(
                          updateSvgTextNode(
                            parsed.sanitizedSvg,
                            t.index,
                            e.target.value
                          )
                        )
                      }
                      className="w-full px-2.5 py-1.5 text-xs bg-slate-900 border border-slate-800 rounded-lg text-slate-100 focus:outline-none focus:border-amber-500"
                    />
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Color Restyler */}
          {parsed.colors.length > 0 && (
            <section className="space-y-2">
              <h4 className="text-xs font-semibold text-slate-300">
                Palette Colors
              </h4>
              <div className="grid grid-cols-2 gap-2">
                {parsed.colors.map((token) => (
                  <label
                    key={token.color}
                    className="flex items-center gap-2 px-2 py-1.5 bg-slate-900 border border-slate-800 rounded-lg cursor-pointer hover:border-slate-700"
                  >
                    <input
                      type="color"
                      value={token.color}
                      onChange={(e) =>
                        onUpdateSvg(
                          replaceSvgColor(
                            parsed.sanitizedSvg,
                            token.color,
                            e.target.value
                          )
                        )
                      }
                      className="w-5 h-5 rounded bg-transparent border-0 cursor-pointer shrink-0"
                    />
                    <span className="font-mono text-[11px] text-slate-300 truncate">
                      {token.color}
                    </span>
                  </label>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
};
