import DOMPurify from "dompurify";
import type {
  SvgColorToken,
  SvgLayerNode,
  SvgTextNode,
} from "../types/studio";

export function sanitizeSvg(rawSvg: string): string {
  return DOMPurify.sanitize(rawSvg, { USE_PROFILES: { svg: true } });
}

function parseSvgDocument(svgString: string): {
  doc: Document;
  svgEl: SVGSVGElement;
} {
  const clean = sanitizeSvg(svgString);
  const parser = new DOMParser();
  const doc = parser.parseFromString(clean, "image/svg+xml");
  const svgEl = doc.querySelector("svg");
  if (!svgEl) {
    throw new Error("Invalid SVG markup.");
  }
  return { doc, svgEl: svgEl as unknown as SVGSVGElement };
}

function serializeSvgElement(svgEl: SVGSVGElement): string {
  const serializer = new XMLSerializer();
  const raw = serializer.serializeToString(svgEl);
  return sanitizeSvg(raw);
}

/**
 * Finds the active list of <g> layers. If <svg> has a single wrapper <g>
 * containing child <g> groups and no direct geometric children, unwraps one level
 * so layer toggling & reordering works intuitively.
 */
function getEditableGroupElements(svgEl: SVGSVGElement): Element[] {
  const directGroups = Array.from(svgEl.children).filter(
    (el) => el.tagName.toLowerCase() === "g"
  );
  if (directGroups.length === 1) {
    const wrapper = directGroups[0];
    const nestedGroups = Array.from(wrapper.children).filter(
      (el) => el.tagName.toLowerCase() === "g"
    );
    if (nestedGroups.length > 1) {
      return nestedGroups;
    }
  }
  return directGroups;
}

function inferLayerLabel(el: Element, idx: number): string {
  const id = el.getAttribute("id");
  if (id) {
    return id
      .replace(/[-_]+/g, " ")
      .replace(/\b\w/g, (c) => c.toUpperCase());
  }
  const aria = el.getAttribute("aria-label") || el.getAttribute("data-name");
  if (aria) return aria;
  const firstText = el.querySelector("text")?.textContent?.trim();
  if (firstText) {
    return firstText.length > 24 ? `${firstText.slice(0, 24)}...` : firstText;
  }
  return `Layer ${idx + 1}`;
}

export function extractSvgMetadata(svgString: string): {
  sanitizedSvg: string;
  layers: SvgLayerNode[];
  texts: SvgTextNode[];
  colors: SvgColorToken[];
} {
  const sanitizedSvg = sanitizeSvg(svgString);
  if (!sanitizedSvg.trim()) {
    return { sanitizedSvg: "", layers: [], texts: [], colors: [] };
  }

  const { svgEl } = parseSvgDocument(sanitizedSvg);
  const groupEls = getEditableGroupElements(svgEl);

  const layers: SvgLayerNode[] = groupEls.map((el, index) => {
    const display = el.getAttribute("display");
    const style = el.getAttribute("style") || "";
    const isHidden =
      display === "none" ||
      /display\s*:\s*none/i.test(style) ||
      el.getAttribute("visibility") === "hidden";
    return {
      index,
      id: el.getAttribute("id") || `layer-${index}`,
      label: inferLayerLabel(el, index),
      visible: !isHidden,
      elementCount: el.querySelectorAll("*").length,
    };
  });

  const textEls = Array.from(svgEl.querySelectorAll("text"));
  const texts: SvgTextNode[] = textEls.map((el, index) => {
    const parentGroup = el.closest("g");
    const layerIdx = parentGroup ? groupEls.indexOf(parentGroup) : -1;
    const layerLabel =
      layerIdx >= 0 ? layers[layerIdx].label : "Root Graphic";
    return {
      index,
      id: el.getAttribute("id") || `text-${index}`,
      text: el.textContent ?? "",
      layerLabel,
    };
  });

  const colorCounts = new Map<string, number>();
  const allNodes = [svgEl, ...Array.from(svgEl.querySelectorAll("*"))];
  for (const node of allNodes) {
    for (const attr of ["fill", "stroke", "stop-color"]) {
      const val = node.getAttribute(attr)?.trim();
      if (val && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(val)) {
        const normalized = normalizeHexColor(val);
        colorCounts.set(normalized, (colorCounts.get(normalized) ?? 0) + 1);
      }
    }
  }

  const colors: SvgColorToken[] = Array.from(colorCounts.entries())
    .map(([color, count]) => ({ color, count }))
    .sort((a, b) => b.count - a.count);

  return { sanitizedSvg, layers, texts, colors };
}

function normalizeHexColor(hex: string): string {
  const clean = hex.trim().toUpperCase();
  if (clean.length === 4) {
    return `#${clean[1]}${clean[1]}${clean[2]}${clean[2]}${clean[3]}${clean[3]}`;
  }
  return clean;
}

export function toggleSvgLayerVisibility(
  svgString: string,
  layerIndex: number
): string {
  const { svgEl } = parseSvgDocument(svgString);
  const groups = getEditableGroupElements(svgEl);
  const target = groups[layerIndex];
  if (!target) return sanitizeSvg(svgString);

  const isCurrentlyHidden = target.getAttribute("display") === "none";
  if (isCurrentlyHidden) {
    target.removeAttribute("display");
    target.removeAttribute("visibility");
  } else {
    target.setAttribute("display", "none");
  }
  return serializeSvgElement(svgEl);
}

export function moveSvgLayer(
  svgString: string,
  layerIndex: number,
  direction: "up" | "down"
): string {
  const { svgEl } = parseSvgDocument(svgString);
  const groups = getEditableGroupElements(svgEl);
  const target = groups[layerIndex];
  if (!target || !target.parentElement) return sanitizeSvg(svgString);

  const parent = target.parentElement;
  // Note: In SVG paint order, later siblings render ON TOP of earlier siblings.
  // "up" moves layer higher in visual stack (toward end of parent children).
  // "down" moves layer lower in visual stack (toward start of parent children).
  if (direction === "up") {
    const next = groups[layerIndex + 1];
    if (!next) return sanitizeSvg(svgString);
    parent.insertBefore(next, target);
  } else {
    const prev = groups[layerIndex - 1];
    if (!prev) return sanitizeSvg(svgString);
    parent.insertBefore(target, prev);
  }
  return serializeSvgElement(svgEl);
}

export function updateSvgTextNode(
  svgString: string,
  textIndex: number,
  newText: string
): string {
  const { svgEl } = parseSvgDocument(svgString);
  const textEls = Array.from(svgEl.querySelectorAll("text"));
  const target = textEls[textIndex];
  if (!target) return sanitizeSvg(svgString);

  const tspans = Array.from(target.querySelectorAll("tspan"));
  if (tspans.length === 1) {
    tspans[0].textContent = newText;
  } else {
    target.textContent = newText;
  }
  return serializeSvgElement(svgEl);
}

export function replaceSvgColor(
  svgString: string,
  oldHex: string,
  newHex: string
): string {
  const { svgEl } = parseSvgDocument(svgString);
  const targetOld = normalizeHexColor(oldHex);
  const targetNew = normalizeHexColor(newHex);
  const allNodes = [svgEl, ...Array.from(svgEl.querySelectorAll("*"))];

  for (const node of allNodes) {
    for (const attr of ["fill", "stroke", "stop-color"]) {
      const val = node.getAttribute(attr);
      if (val && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(val)) {
        if (normalizeHexColor(val) === targetOld) {
          node.setAttribute(attr, targetNew);
        }
      }
    }
  }
  return serializeSvgElement(svgEl);
}

export const STARTER_SVG_TEMPLATES: Array<{
  id: string;
  name: string;
  description: string;
  svg: string;
}> = [
  {
    id: "speaker-lower-third",
    name: "Speaker Lower-Third",
    description: "Clean editorial nameplate with accent bar and role subtitle",
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 160" width="640" height="160">
  <g id="card-backdrop">
    <rect x="20" y="24" width="580" height="112" rx="10" fill="#0F172A" fill-opacity="0.92" stroke="#334155" stroke-width="2" />
  </g>
  <g id="accent-stripe">
    <rect x="36" y="42" width="8" height="76" rx="4" fill="#F59E0B" />
  </g>
  <g id="speaker-name">
    <text x="64" y="76" fill="#F8FAFC" font-family="Outfit, sans-serif" font-size="32" font-weight="700">Alex Rivera</text>
  </g>
  <g id="speaker-role">
    <text x="64" y="108" fill="#94A3B8" font-family="Plus Jakarta Sans, sans-serif" font-size="20" font-weight="500">Creative Director · Studio Episode 04</text>
  </g>
</svg>`,
  },
  {
    id: "chapter-badge",
    name: "Chapter Title Badge",
    description: "Structured top-corner chapter indicator with index",
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 460 120" width="460" height="120">
  <g id="badge-frame">
    <rect x="12" y="14" width="436" height="92" rx="8" fill="#111827" fill-opacity="0.9" stroke="#374151" stroke-width="2" />
  </g>
  <g id="chapter-index-box">
    <rect x="26" y="28" width="64" height="64" rx="6" fill="#F59E0B" />
    <text x="58" y="70" text-anchor="middle" fill="#090A0F" font-family="JetBrains Mono, monospace" font-size="28" font-weight="700">01</text>
  </g>
  <g id="chapter-title">
    <text x="110" y="56" fill="#F8FAFC" font-family="Outfit, sans-serif" font-size="24" font-weight="700">Key Takeaway</text>
  </g>
  <g id="chapter-subtitle">
    <text x="110" y="84" fill="#CBD5E1" font-family="Plus Jakarta Sans, sans-serif" font-size="16" font-weight="500">Workflow walkthrough &amp; demo</text>
  </g>
</svg>`,
  },
  {
    id: "callout-watermark",
    name: "Channel Corner Bug",
    description: "Minimalist corner brand mark and handle",
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 96" width="360" height="96">
  <g id="plate-bg">
    <rect x="10" y="12" width="340" height="72" rx="8" fill="#090A0F" fill-opacity="0.82" stroke="#1E293B" stroke-width="2" />
  </g>
  <g id="brand-mark">
    <rect x="26" y="28" width="40" height="40" rx="6" fill="#F59E0B" />
    <polygon points="41,38 41,58 57,48" fill="#090A0F" />
  </g>
  <g id="channel-label">
    <text x="82" y="56" fill="#F8FAFC" font-family="Outfit, sans-serif" font-size="22" font-weight="600">@frametype.studio</text>
  </g>
</svg>`,
  },
];
