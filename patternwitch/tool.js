import {
  MIN_SIZE,
  MAX_SIZE,
  MIN_COLORS,
  MAX_COLORS,
  ICON_SIZE,
  makePixels,
  iconOf,
  setIconCell,
  shiftIcons,
} from "./datatype.js";

// ============================================================================
// Styles
// ============================================================================

const STYLES = `
@layer package {
  :root, :host, [theme] {
    --pw-bg: var(--editor-fill, #fff);
    --pw-fg: var(--editor-line, #1a1a1a);
    --pw-muted: var(--editor-line-offset-50, #888);
    --pw-panel: color-mix(in oklch, var(--editor-fill), var(--editor-line) 4%);
    --pw-border: var(--editor-fill-offset-20, #ddd);
    --pw-hover: color-mix(in oklch, var(--editor-fill), var(--editor-line) 8%);
    --pw-accent: var(--studio-primary, #35f7ca);
    --pw-accent-soft: color-mix(in oklch, var(--studio-primary, #35f7ca), var(--editor-fill) 78%);
    --pw-danger: var(--studio-danger, #e5484d);
    --pw-grid-line: color-mix(in oklch, var(--editor-line), transparent 88%);
    --pw-scrim: color-mix(in oklch, var(--editor-line), transparent 60%);
    --pw-family: var(--editor-family-sans, system-ui, sans-serif);
    --pw-family-code: var(--editor-family-code, ui-monospace, monospace);
    --pw-shadow: var(--studio-shadow-lg, 0 8px 32px rgba(0,0,0,.18));
    --pw-shadow-sm: var(--studio-shadow-sm, 0 1px 4px rgba(0,0,0,.2));
  }
}

.patternwitch {
  height: 100%;
  display: flex;
  flex-direction: column;
  background: var(--pw-bg);
  color: var(--pw-fg);
  font-family: var(--pw-family);
  box-sizing: border-box;
  overflow: hidden;
  user-select: none;
  outline: none;
}
.patternwitch * { box-sizing: border-box; }

/* Toolbar */
.patternwitch .toolbar {
  display: flex;
  align-items: center;
  gap: var(--studio-space-2xs, 4px);
  padding: var(--studio-space-xs, 8px) var(--studio-space-sm, 12px);
  border-bottom: 1px solid var(--pw-border);
}
.patternwitch .tool-group {
  display: flex;
  align-items: center;
  gap: var(--studio-space-2xs, 4px);
}
.patternwitch .spacer { flex: 1; }

.patternwitch .btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 34px;
  min-width: 34px;
  padding: 0 10px;
  border: 1px solid var(--pw-border);
  border-radius: var(--studio-radius-sm, 6px);
  background: var(--pw-bg);
  color: var(--pw-fg);
  font: inherit;
  font-size: 13px;
  cursor: pointer;
  transition: background var(--studio-transition-fast, .1s ease),
              border-color var(--studio-transition-fast, .1s ease);
}
.patternwitch .btn:hover { background: var(--pw-hover); }
.patternwitch .btn svg { width: 17px; height: 17px; display: block; }
.patternwitch .btn[data-active] {
  border-color: var(--pw-accent);
  background: var(--pw-accent-soft);
}
.patternwitch .btn[data-danger]:hover {
  border-color: var(--pw-danger);
  color: var(--pw-danger);
}
.patternwitch .btn:disabled {
  opacity: .4;
  cursor: default;
}
.patternwitch .zoom-level {
  min-width: 56px;
  font-variant-numeric: tabular-nums;
}

/* Palette strip */
.patternwitch .palette {
  display: flex;
  align-items: center;
  gap: var(--studio-space-2xs, 6px);
  padding: var(--studio-space-xs, 8px) var(--studio-space-sm, 12px);
  border-bottom: 1px solid var(--pw-border);
  flex-wrap: wrap;
}
.patternwitch .swatch {
  width: 30px;
  height: 30px;
  border-radius: var(--studio-radius-round, 9999px);
  border: 2px solid var(--pw-border);
  cursor: pointer;
  padding: 0;
  transition: transform var(--studio-transition-fast, .1s ease);
  position: relative;
}
.patternwitch .swatch:hover { transform: scale(1.08); }
.patternwitch .swatch[data-active] {
  border-color: var(--pw-fg);
  box-shadow: 0 0 0 2px var(--pw-bg), 0 0 0 4px var(--pw-accent);
}
/* An icon pot shows its icon, square so the corners aren't cut off. */
.patternwitch .swatch[data-icon] {
  border-radius: var(--studio-radius-sm, 6px);
  image-rendering: pixelated;
}

/* Canvas stage: a fixed frame around a viewport that scrolls once the
   drawing is zoomed past it. */
.patternwitch .stage {
  flex: 1;
  min-height: 0;
  position: relative;
  overflow: hidden;
  background:
    repeating-conic-gradient(var(--pw-panel) 0% 25%, transparent 0% 50%)
    0 0 / 20px 20px;
}
.patternwitch .viewport {
  position: absolute;
  inset: 0;
  overflow: auto;
  display: flex;
}
/* margin: auto centres the drawing while it fits and, unlike centring on the
   flex container, leaves every edge reachable by scrolling once it doesn't. */
.patternwitch .canvas-pad {
  flex: none;
  margin: auto;
  padding: 28px;
}
.patternwitch .viewport[data-panning] { cursor: grabbing; }
.patternwitch .canvas-wrap {
  position: relative;
  box-shadow: var(--pw-shadow);
  line-height: 0;
}
.patternwitch canvas {
  display: block;
  image-rendering: pixelated;
  image-rendering: crisp-edges;
  touch-action: none;
  cursor: crosshair;
}
.patternwitch .grid-overlay {
  position: absolute;
  inset: 0;
  pointer-events: none;
  background-image:
    linear-gradient(to right, var(--pw-grid-line) 1px, transparent 1px),
    linear-gradient(to bottom, var(--pw-grid-line) 1px, transparent 1px);
  opacity: 0;
  transition: opacity var(--studio-transition-fast, .1s ease);
}
.patternwitch .grid-overlay[data-show] { opacity: 1; }

/* Resize grip, bottom-right */
.patternwitch .grip {
  position: absolute;
  right: -6px;
  bottom: -6px;
  width: 18px;
  height: 18px;
  border-radius: var(--studio-radius-round, 9999px);
  background: var(--pw-bg);
  border: 2px solid var(--pw-accent);
  cursor: nwse-resize;
  box-shadow: var(--pw-shadow-sm);
}
.patternwitch .grip:hover { background: var(--pw-accent); }

.patternwitch .caption {
  position: absolute;
  left: 14px;
  bottom: 8px;
  padding: 2px 6px;
  border-radius: var(--studio-radius-sm, 6px);
  background: var(--pw-bg);
  pointer-events: none;
  font-size: 11px;
  letter-spacing: .04em;
  color: var(--pw-muted);
  text-transform: uppercase;
}

/* Settings modal */
.patternwitch .modal-backdrop {
  position: absolute;
  inset: 0;
  background: var(--pw-scrim);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 10;
}
.patternwitch .modal {
  width: min(380px, 90%);
  max-height: 90%;
  overflow: auto;
  background: var(--pw-bg);
  border: 1px solid var(--pw-border);
  border-radius: var(--studio-radius-lg, 12px);
  box-shadow: var(--pw-shadow);
  padding: var(--studio-space-md, 18px);
}
.patternwitch .modal h2 {
  margin: 0 0 var(--studio-space-sm, 12px);
  font-size: 16px;
  display: flex;
  align-items: center;
  gap: 8px;
}
.patternwitch .modal h2 svg {
  width: 18px;
  height: 18px;
  flex: none;
}
.patternwitch .modal .section-label {
  font-size: 11px;
  text-transform: uppercase;
  letter-spacing: .05em;
  color: var(--pw-muted);
  margin: var(--studio-space-md, 18px) 0 var(--studio-space-2xs, 6px);
}
.patternwitch .palette-editor {
  display: flex;
  flex-direction: column;
  gap: var(--studio-space-2xs, 6px);
}
.patternwitch .palette-row {
  display: flex;
  align-items: center;
  gap: var(--studio-space-xs, 8px);
}
.patternwitch .palette-row input[type="color"] {
  width: 42px;
  height: 34px;
  padding: 0;
  border: 1px solid var(--pw-border);
  border-radius: var(--studio-radius-sm, 6px);
  background: none;
  cursor: pointer;
}
.patternwitch .palette-row .hex {
  flex: 1;
  font-family: var(--pw-family-code);
  font-size: 13px;
  color: var(--pw-muted);
}
.patternwitch .palette-row .btn img {
  width: 20px;
  height: 20px;
  display: block;
  image-rendering: pixelated;
}
.patternwitch .icon-editor {
  display: flex;
  align-items: flex-start;
  gap: var(--studio-space-sm, 12px);
  padding: var(--studio-space-xs, 8px);
  border: 1px solid var(--pw-border);
  border-radius: var(--studio-radius-sm, 6px);
  background: var(--pw-panel);
}
.patternwitch .icon-grid {
  flex: none;
  display: grid;
  grid-template-columns: repeat(${ICON_SIZE}, 20px);
  gap: 1px;
  background: var(--pw-border);
  border: 1px solid var(--pw-border);
  touch-action: none;
  cursor: crosshair;
}
.patternwitch .icon-cell {
  width: 20px;
  height: 20px;
  background: var(--icon-bg);
}
.patternwitch .icon-cell[data-on] { background: var(--icon-fg); }
.patternwitch .icon-side {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--studio-space-xs, 8px);
  font-size: 12px;
  line-height: 1.4;
  color: var(--pw-muted);
}
.patternwitch .add-color { margin-top: var(--studio-space-xs, 8px); }
.patternwitch .size-row {
  display: flex;
  align-items: center;
  gap: var(--studio-space-sm, 12px);
}
.patternwitch .size-row label {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
}
.patternwitch .size-row input[type="number"] {
  width: 68px;
  height: 34px;
  padding: 0 8px;
  border: 1px solid var(--pw-border);
  border-radius: var(--studio-radius-sm, 6px);
  background: var(--pw-bg);
  color: var(--pw-fg);
  font: inherit;
}
.patternwitch .modal-actions {
  display: flex;
  justify-content: flex-end;
  gap: var(--studio-space-2xs, 6px);
  margin-top: var(--studio-space-md, 18px);
}
`;

// ============================================================================
// Icons (inline lucide-style SVG)
// ============================================================================

const ICONS = {
  pencil: `<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/>`,
  fill: `<path d="m19 11-8-8-8.6 8.6a2 2 0 0 0 0 2.8l5.2 5.2a2 2 0 0 0 2.8 0L19 11Z"/><path d="m5 2 5 5"/><path d="M2 13h15"/><path d="M22 20a2 2 0 1 1-4 0c0-1.6 1.7-2.4 2-4 .3 1.6 2 2.4 2 4Z"/>`,
  undo: `<path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13"/>`,
  trash: `<path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>`,
  cog: `<path d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"/>`,
  plus: `<path d="M12 5v14"/><path d="M5 12h14"/>`,
  x: `<path d="M18 6 6 18"/><path d="M6 6l12 12"/>`,
  grid: `<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M3 9h18"/><path d="M3 15h18"/><path d="M9 3v18"/><path d="M15 3v18"/>`,
  zoomIn: `<circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/><path d="M11 8v6"/><path d="M8 11h6"/>`,
  zoomOut: `<circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/><path d="M8 11h6"/>`,
  shapes: `<path d="M8.3 10a.7.7 0 0 1-.626-1.079L11.4 3a.7.7 0 0 1 1.198-.043L16.3 8.9a.7.7 0 0 1-.572 1.1Z"/><rect x="3" y="14" width="7" height="7" rx="1"/><circle cx="17.5" cy="17.5" r="3.5"/>`,
};

function icon(name) {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`;
}

// Crosshair (hotspot at 8,8) with the tool's icon small at the bottom-right.
// Everything is drawn twice, white halo under black, so it reads on any pixel.
function toolCursor(name) {
  const cross = `M8.5 1.5v5M8.5 10.5v5M1.5 8.5h5M10.5 8.5h5`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32" fill="none" stroke-linejoin="round">
    <path d="${cross}" stroke="#fff" stroke-width="3" stroke-linecap="square"/>
    <path d="${cross}" stroke="#000" stroke-width="1" stroke-linecap="square"/>
    <g transform="translate(15 15) scale(.6)" stroke-linecap="round">
      <g stroke="#fff" stroke-width="6">${ICONS[name]}</g>
      <g stroke="#000" stroke-width="2">${ICONS[name]}</g>
    </g>
  </svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") 8 8, crosshair`;
}

const TOOL_ICONS = { draw: "pencil", fill: "fill" };
const TOOL_CURSORS = Object.fromEntries(
  Object.entries(TOOL_ICONS).map(([tool, name]) => [tool, toolCursor(name)]),
);

// ============================================================================
// Tool
// ============================================================================

export default function PatternWitchTool(handle, element) {
  const root = document.createElement("div");
  root.className = "patternwitch";
  // Focusable, so keyboard shortcuts only fire while you're in this tool.
  root.tabIndex = -1;
  const style = document.createElement("style");
  style.textContent = STYLES;
  element.append(style, root);

  // ---- local UI state ----
  let activeColor = 0;
  let activeTool = "draw"; // "draw" | "fill"
  let showSettings = false;
  let iconEditing = null; // pot whose icon editor is open in settings
  let zoom = 1; // 1 fits the whole drawing in the stage; per viewer, not in the doc
  let scale = 1; // canvas pixels per cell: ICON_SIZE while icons are showing
  let tiles = []; // per pot: a small canvas of its icon, or null for a flat colour
  const HISTORY_MAX = 200;
  const MAX_CELL = 64; // screen px per cell at full zoom
  const ZOOM_STEP = 1.5;

  // ---- helpers ----
  const getDoc = () => handle.doc();
  const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
  const snapshot = () => getDoc().pixels.map((row) => row.slice());

  // ============================================================
  // Undo: commands, not snapshots
  // ============================================================
  // An op makes a change to the doc and returns the op that reverses it (or
  // null if it changed nothing). Undoing an op returns the op that redoes it,
  // so the same shape runs both ways.
  //
  // Inverses only touch what this user did, and they check before they write:
  // a cell a peer has painted since is left alone. So undo stays local while
  // someone else is drawing on the same canvas.
  const history = []; // inverse ops, for undo (local)
  const future = []; // inverse-of-inverse ops, for redo (local)

  function run(op) {
    const inverse = op();
    if (!inverse) return;
    history.push(inverse);
    if (history.length > HISTORY_MAX) history.shift();
    future.length = 0; // a new edit forks history; the old future is gone
  }

  function undo() {
    const op = history.pop();
    if (!op) return;
    const redoOp = op();
    if (redoOp) future.push(redoOp);
  }

  function redo() {
    const op = future.pop();
    if (!op) return;
    const undoOp = op();
    if (undoOp) history.push(undoOp);
  }

  // Run several ops as one; the inverse runs their inverses backwards.
  const sequence = (ops) => () => {
    const inverses = ops.map((op) => op()).filter(Boolean).reverse();
    return inverses.length ? sequence(inverses) : null;
  };

  // Set cells, each [x, y, to, expected?]. With `expected`, a cell is only
  // written if it still holds that value, which is how inverses avoid
  // clobbering peers. Cell by cell, never whole rows: replacing rows makes
  // concurrent edits merge as list insertions, shifting pixels sideways.
  function paintOp(cells) {
    const done = [];
    handle.change((d) => {
      for (const [x, y, to, expected] of cells) {
        if (y >= d.height || x >= d.width) continue;
        const current = d.pixels[y][x];
        if (expected !== undefined && current !== expected) continue;
        if (current === to) continue;
        d.pixels[y][x] = to;
        done.push([x, y, current, to]);
      }
    });
    return done.length ? () => paintOp(done) : null;
  }

  // Every cell where `next` differs from the doc, as paintOp cells.
  function diffCells(next) {
    const { pixels } = getDoc();
    const cells = [];
    for (let y = 0; y < next.length; y++)
      for (let x = 0; x < next[y].length; x++)
        if (pixels[y][x] !== next[y][x]) cells.push([x, y, next[y][x]]);
    return cells;
  }

  // Resize in place (trim / extend rows and columns) so cells inside both
  // sizes are never rewritten and peers' paint there survives. The inverse
  // resizes back and restores the cropped cells, unless something has since
  // been painted over the blank space they come back into.
  function resizeOp(newW, newH) {
    newW = clamp(Math.round(newW), MIN_SIZE, MAX_SIZE);
    newH = clamp(Math.round(newH), MIN_SIZE, MAX_SIZE);
    const { width: oldW, height: oldH } = getDoc();
    if (newW === oldW && newH === oldH) return null;
    const cropped = [];
    handle.change((d) => {
      for (let y = 0; y < oldH; y++)
        for (let x = y < newH ? newW : 0; x < oldW; x++)
          if (d.pixels[y][x] !== 0) cropped.push([x, y, d.pixels[y][x], 0]);
      if (oldH > newH) d.pixels.splice(newH, oldH - newH);
      for (let y = 0; y < Math.min(oldH, newH); y++) {
        const row = d.pixels[y];
        if (oldW > newW) row.splice(newW, oldW - newW);
        else if (newW > oldW) row.push(...new Array(newW - oldW).fill(0));
      }
      for (let y = oldH; y < newH; y++) d.pixels.push(new Array(newW).fill(0));
      d.width = newW;
      d.height = newH;
    });
    return sequence([() => resizeOp(oldW, oldH), () => paintOp(cropped)]);
  }

  function floodFill(sx, sy, target) {
    const doc = getDoc();
    const { width, height } = doc;
    const from = doc.pixels[sy][sx];
    if (from === target) return;
    const grid = snapshot();
    const stack = [[sx, sy]];
    while (stack.length) {
      const [x, y] = stack.pop();
      if (x < 0 || y < 0 || x >= width || y >= height) continue;
      if (grid[y][x] !== from) continue;
      grid[y][x] = target;
      stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
    }
    const cells = diffCells(grid);
    run(() => paintOp(cells));
  }

  function clearAll() {
    const { width, height } = getDoc();
    const cells = diffCells(makePixels(width, height, activeColor));
    run(() => paintOp(cells));
  }

  // ============================================================
  // Static UI skeleton (built once)
  // ============================================================
  root.innerHTML = `
    <div class="toolbar">
      <div class="tool-group">
        <button class="btn" data-tool="draw" title="Brush (B)">${icon("pencil")}</button>
        <button class="btn" data-tool="fill" title="Fill (F)">${icon("fill")}</button>
      </div>
      <div class="tool-group">
        <button class="btn" data-act="undo" title="Undo (⌘Z)">${icon("undo")}</button>
        <button class="btn" data-act="clear" data-danger title="Clear all">${icon("trash")}</button>
      </div>
      <div class="spacer"></div>
      <div class="tool-group">
        <button class="btn" data-act="zoom-out" title="Zoom out (−)">${icon("zoomOut")}</button>
        <button class="btn zoom-level" data-act="zoom-fit" title="Fit to window"></button>
        <button class="btn" data-act="zoom-in" title="Zoom in (+)">${icon("zoomIn")}</button>
      </div>
      <button class="btn" data-act="settings" title="Settings">${icon("cog")}</button>
    </div>
    <div class="palette"></div>
    <div class="stage">
      <div class="viewport">
        <div class="canvas-pad">
          <div class="canvas-wrap">
            <canvas></canvas>
            <div class="grid-overlay"></div>
            <div class="grip" title="Drag to resize canvas"></div>
          </div>
        </div>
      </div>
      <div class="caption"></div>
    </div>
    <div class="modal-mount"></div>
  `;

  const canvas = root.querySelector("canvas");
  const ctx = canvas.getContext("2d");
  const stage = root.querySelector(".stage");
  const viewport = root.querySelector(".viewport");
  const gridOverlay = root.querySelector(".grid-overlay");
  const paletteEl = root.querySelector(".palette");
  const captionEl = root.querySelector(".caption");
  const grip = root.querySelector(".grip");
  const modalMount = root.querySelector(".modal-mount");

  // ============================================================
  // Rendering
  // ============================================================
  // One small canvas per icon pot: the icon in the pot's colour on colour 0.
  function makeTiles(doc) {
    return doc.palette.map((hex, pot) => {
      const rows = iconOf(doc, pot);
      if (!rows) return null;
      const tile = document.createElement("canvas");
      tile.width = tile.height = ICON_SIZE;
      const t = tile.getContext("2d");
      t.fillStyle = doc.palette[0];
      t.fillRect(0, 0, ICON_SIZE, ICON_SIZE);
      t.fillStyle = hex;
      for (let y = 0; y < ICON_SIZE; y++)
        for (let x = 0; x < ICON_SIZE; x++)
          if (rows[y]?.[x]) t.fillRect(x, y, 1, 1);
      return tile;
    });
  }

  // A cell is `scale` canvas pixels square. While icons are showing, an icon
  // pot's cells get its icon; otherwise every cell is its pot's flat colour.
  function paintPixel(x, y, color) {
    const tile = scale > 1 && tiles[color];
    if (tile) {
      ctx.drawImage(tile, x * scale, y * scale);
      return;
    }
    const { palette } = getDoc();
    ctx.fillStyle = palette[color] || palette[0];
    ctx.fillRect(x * scale, y * scale, scale, scale);
  }

  function drawCanvas() {
    const doc = getDoc();
    const { width, height, pixels } = doc;
    tiles = makeTiles(doc);
    layout(); // settles `scale`
    if (canvas.width !== width * scale || canvas.height !== height * scale) {
      canvas.width = width * scale;
      canvas.height = height * scale;
    }
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) paintPixel(x, y, pixels[y][x]);
    // A change landing mid-stroke must not erase what isn't committed yet.
    if (strokeCells)
      for (const [k, color] of strokeCells) {
        const [x, y] = k.split(",");
        paintPixel(Number(x), Number(y), color);
      }
  }

  // Screen px per cell when the whole drawing fits in the stage.
  function fitCell() {
    const { width, height } = getDoc();
    const pad = 56;
    const availW = Math.max(40, stage.clientWidth - pad);
    const availH = Math.max(40, stage.clientHeight - pad);
    return Math.max(1, Math.floor(Math.min(availW / width, availH / height)));
  }

  // Zoom tops out at MAX_CELL px per cell (or at fit, if that's already more).
  const maxZoom = () => Math.max(1, MAX_CELL / fitCell());

  // Size the canvas on screen for the current zoom, keeping square cells.
  // Returns true if the canvas needs redrawing, because icons have come into
  // or gone out of view.
  function layout() {
    const { width, height } = getDoc();
    zoom = clamp(zoom, 1, maxZoom());
    let cell = Math.max(1, Math.round(fitCell() * zoom));
    // Icons show once a cell is big enough to hold one. Zoomed in, the cell
    // is nudged up to a whole number of screen pixels per icon pixel, so the
    // icons come out with even lines. At fit it is left alone: drawing a
    // first icon must not make the canvas change size.
    const hasIcons = tiles.some(Boolean);
    const showIcons = hasIcons && cell >= ICON_SIZE;
    if (showIcons && zoom > 1) {
      const unit = ICON_SIZE / Math.max(1, Math.round(window.devicePixelRatio || 1));
      cell = Math.ceil(cell / unit) * unit;
    }
    const redraw = scale !== (showIcons ? ICON_SIZE : 1);
    scale = showIcons ? ICON_SIZE : 1;
    canvas.style.width = cell * width + "px";
    canvas.style.height = cell * height + "px";
    gridOverlay.style.backgroundSize = `${cell}px ${cell}px`;
    gridOverlay.toggleAttribute("data-show", cell >= 6);
    captionEl.textContent =
      `${width} × ${height} px` +
      (hasIcons && !showIcons ? " · zoom in to see icons" : "");
    renderZoom();
    return redraw;
  }

  function relayout() {
    if (layout()) drawCanvas();
  }

  function renderZoom() {
    root.querySelector(".zoom-level").textContent = `${Math.round(zoom * 100)}%`;
    root.querySelector('[data-act="zoom-out"]').disabled = zoom <= 1;
    root.querySelector('[data-act="zoom-in"]').disabled = zoom >= maxZoom();
  }

  // Zoom, keeping the point of the drawing under `anchor` (client x/y; the
  // middle of the view if none) where it is on screen.
  function setZoom(next, anchor) {
    next = clamp(next, 1, maxZoom());
    if (next === zoom) return;
    const view = viewport.getBoundingClientRect();
    const ax = anchor ? anchor.x : view.left + viewport.clientWidth / 2;
    const ay = anchor ? anchor.y : view.top + viewport.clientHeight / 2;
    const before = canvas.getBoundingClientRect();
    const fx = (ax - before.left) / before.width;
    const fy = (ay - before.top) / before.height;
    zoom = next;
    relayout();
    const after = canvas.getBoundingClientRect();
    viewport.scrollLeft += after.left + fx * after.width - ax;
    viewport.scrollTop += after.top + fy * after.height - ay;
  }

  function renderPalette() {
    const { palette } = getDoc();
    if (activeColor >= palette.length) activeColor = 0;
    paletteEl.innerHTML = "";
    palette.forEach((hex, i) => {
      const b = document.createElement("button");
      b.className = "swatch";
      b.style.background = hex;
      if (tiles[i]) {
        b.setAttribute("data-icon", "");
        b.style.backgroundImage = `url(${tiles[i].toDataURL()})`;
        b.style.backgroundSize = "cover";
      }
      b.title = `Colour ${i + 1} (${hex})`;
      if (i === activeColor) b.setAttribute("data-active", "");
      b.addEventListener("click", () => {
        activeColor = i;
        renderPalette();
      });
      paletteEl.append(b);
    });
  }

  function renderToolbar() {
    root.querySelectorAll("[data-tool]").forEach((el) => {
      el.toggleAttribute("data-active", el.dataset.tool === activeTool);
    });
    canvas.style.cursor = TOOL_CURSORS[activeTool];
  }

  // ============================================================
  // Painting interaction
  // ============================================================

  // Cell under the pointer. Clamped to the grid so a drag that leaves the
  // canvas keeps tracking the edge instead of jumping on re-entry.
  function cellFromEvent(e) {
    const rect = canvas.getBoundingClientRect();
    const { width, height } = getDoc();
    const x = Math.floor(((e.clientX - rect.left) / rect.width) * width);
    const y = Math.floor(((e.clientY - rect.top) / rect.height) * height);
    return {
      x: clamp(x, 0, width - 1),
      y: clamp(y, 0, height - 1),
      inside: x >= 0 && y >= 0 && x < width && y < height,
    };
  }

  let painting = false;
  let strokeCells = null; // Map<"x,y", colour> of pending changes
  let lastCell = null; // last painted cell in the current stroke

  function paintCell(x, y) {
    const k = `${x},${y}`;
    const current = strokeCells.has(k) ? strokeCells.get(k) : getDoc().pixels[y][x];
    if (current === activeColor) return;
    strokeCells.set(k, activeColor);
    paintPixel(x, y, activeColor);
  }

  // Paint a continuous line so fast drags leave no gaps (shapes stay sealed).
  function paintLine(x0, y0, x1, y1) {
    const dx = Math.abs(x1 - x0);
    const dy = Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let err = dx - dy;
    let x = x0;
    let y = y0;
    while (true) {
      paintCell(x, y);
      if (x === x1 && y === y1) break;
      const e2 = 2 * err;
      if (e2 > -dy) {
        err -= dy;
        x += sx;
      }
      if (e2 < dx) {
        err += dx;
        y += sy;
      }
    }
  }

  function commitStroke() {
    const pending = strokeCells;
    strokeCells = null;
    if (!pending || pending.size === 0) return;
    const cells = [...pending].map(([k, color]) => {
      const [x, y] = k.split(",").map(Number);
      return [x, y, color];
    });
    run(() => paintOp(cells));
  }

  canvas.addEventListener("pointerdown", (e) => {
    if (painting) return;
    const c = cellFromEvent(e);
    if (!c.inside) return;
    if (activeTool === "fill") {
      floodFill(c.x, c.y, activeColor);
      return;
    }
    painting = true;
    strokeCells = new Map();
    canvas.setPointerCapture(e.pointerId);
    paintCell(c.x, c.y);
    lastCell = c;
  });

  canvas.addEventListener("pointermove", (e) => {
    if (!painting) return;
    const c = cellFromEvent(e);
    if (lastCell) paintLine(lastCell.x, lastCell.y, c.x, c.y);
    else paintCell(c.x, c.y);
    lastCell = c;
  });

  function endStroke(e) {
    if (!painting) return;
    painting = false;
    lastCell = null;
    if (e && canvas.hasPointerCapture(e.pointerId))
      canvas.releasePointerCapture(e.pointerId);
    commitStroke();
  }
  canvas.addEventListener("pointerup", endStroke);
  canvas.addEventListener("pointercancel", endStroke);

  // ============================================================
  // Toolbar / actions
  // ============================================================
  root.querySelectorAll("[data-tool]").forEach((el) => {
    el.addEventListener("click", () => setTool(el.dataset.tool));
  });
  function setTool(tool) {
    activeTool = tool;
    renderToolbar();
  }

  // Shortcuts, scoped to this tool: the listener is on our root, which only
  // sees keys while focus is inside it. Text-ish inputs in the settings modal
  // keep their own keys.
  root.addEventListener("keydown", (e) => {
    if (e.target.closest("input, textarea, select, [contenteditable]")) return;
    const key = e.key.toLowerCase();
    const mod = e.metaKey || e.ctrlKey;
    if (mod && !e.altKey && key === "z") {
      e.preventDefault();
      e.stopPropagation();
      if (e.shiftKey) redo();
      else undo();
      return;
    }
    if (mod || e.altKey) return;
    // + is shift-= on most keyboards, so zoom is read before shift is ruled out
    if (key === "+" || key === "=") setZoom(zoom * ZOOM_STEP);
    else if (key === "-" || key === "_") setZoom(zoom / ZOOM_STEP);
    else if (e.shiftKey) return;
    else if (key === "b") setTool("draw");
    else if (key === "f") setTool("fill");
    else if (/^[0-9]$/.test(key)) {
      // 1–9 then 0, like the number row: 1 is the first colour, 0 the tenth.
      const i = key === "0" ? 9 : Number(key) - 1;
      if (i >= getDoc().palette.length) return;
      activeColor = i;
      renderPalette();
    } else return;
    e.preventDefault();
    e.stopPropagation();
  });

  // Clicking anywhere in the tool (including the canvas) takes focus, so the
  // shortcuts work straight after painting.
  root.addEventListener("pointerdown", (e) => {
    if (e.target.closest("input")) return;
    root.focus({ preventScroll: true });
  });

  root.querySelector('[data-act="undo"]').addEventListener("click", undo);
  root.querySelector('[data-act="clear"]').addEventListener("click", clearAll);
  root.querySelector('[data-act="settings"]').addEventListener("click", () => {
    showSettings = true;
    renderModal();
  });
  root.querySelector('[data-act="zoom-in"]').addEventListener("click", () => {
    setZoom(zoom * ZOOM_STEP);
  });
  root.querySelector('[data-act="zoom-out"]').addEventListener("click", () => {
    setZoom(zoom / ZOOM_STEP);
  });
  root.querySelector('[data-act="zoom-fit"]').addEventListener("click", () => {
    setZoom(1);
  });

  // ⌘/ctrl + wheel zooms about the pointer; a trackpad pinch arrives the same
  // way. A plain wheel is left alone, to scroll the zoomed drawing.
  viewport.addEventListener(
    "wheel",
    (e) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const dy = clamp(e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY, -100, 100);
      setZoom(zoom * Math.exp(-dy * 0.005), { x: e.clientX, y: e.clientY });
    },
    { passive: false },
  );

  // Middle mouse drags the zoomed drawing around, wherever in the viewport
  // it goes down. Caught on the way in, so the canvas doesn't take it for a
  // brush stroke, nor the grip for a resize.
  viewport.addEventListener(
    "pointerdown",
    (e) => {
      if (e.button !== 1 || painting) return;
      e.preventDefault();
      e.stopPropagation();
      root.focus({ preventScroll: true });
      const startX = e.clientX;
      const startY = e.clientY;
      const startLeft = viewport.scrollLeft;
      const startTop = viewport.scrollTop;
      viewport.setPointerCapture(e.pointerId);
      viewport.toggleAttribute("data-panning", true);

      const onUp = (ev) => {
        if (viewport.hasPointerCapture(ev.pointerId))
          viewport.releasePointerCapture(ev.pointerId);
        viewport.removeEventListener("pointermove", onMove);
        viewport.removeEventListener("pointerup", onUp);
        viewport.removeEventListener("pointercancel", onUp);
        viewport.toggleAttribute("data-panning", false);
      };
      const onMove = (ev) => {
        // let go while another button is still held: there's no pointerup yet
        if (!(ev.buttons & 4)) return onUp(ev);
        viewport.scrollLeft = startLeft - (ev.clientX - startX);
        viewport.scrollTop = startTop - (ev.clientY - startY);
      };
      viewport.addEventListener("pointermove", onMove);
      viewport.addEventListener("pointerup", onUp);
      viewport.addEventListener("pointercancel", onUp);
    },
    true,
  );
  // Windows and Linux would start their own autoscroll on a middle press.
  viewport.addEventListener("mousedown", (e) => {
    if (e.button === 1) e.preventDefault();
  });

  // ============================================================
  // Resize grip (bottom-right)
  // ============================================================
  grip.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    const doc = getDoc();
    const startX = e.clientX;
    const startY = e.clientY;
    const startW = doc.width;
    const startH = doc.height;
    const rect = canvas.getBoundingClientRect();
    const step = Math.max(4, rect.width / doc.width); // px per cell
    grip.setPointerCapture(e.pointerId);
    const steps = []; // each step's inverse; one undo entry for the whole drag

    const onMove = (ev) => {
      const dW = Math.round((ev.clientX - startX) / step);
      const dH = Math.round((ev.clientY - startY) / step);
      const inverse = resizeOp(startW + dW, startH + dH);
      if (inverse) steps.push(inverse);
    };
    const onUp = (ev) => {
      grip.releasePointerCapture(ev.pointerId);
      grip.removeEventListener("pointermove", onMove);
      grip.removeEventListener("pointerup", onUp);
      if (steps.length) run(() => sequence(steps.reverse()));
    };
    grip.addEventListener("pointermove", onMove);
    grip.addEventListener("pointerup", onUp);
  });

  // ============================================================
  // Settings modal
  // ============================================================
  function renderModal() {
    modalMount.innerHTML = "";
    if (!showSettings) return;
    const doc = getDoc();
    if (!(iconEditing > 0 && iconEditing < doc.palette.length)) iconEditing = null;

    const backdrop = document.createElement("div");
    backdrop.className = "modal-backdrop";
    backdrop.addEventListener("pointerdown", (e) => {
      if (e.target === backdrop) {
        showSettings = false;
        renderModal();
      }
    });

    const iconCells = Array.from({ length: ICON_SIZE * ICON_SIZE }, (_, n) =>
      `<div class="icon-cell" data-x="${n % ICON_SIZE}" data-y="${Math.floor(n / ICON_SIZE)}"></div>`,
    ).join("");
    const iconEditor = `
      <div class="icon-editor">
        <div class="icon-grid">${iconCells}</div>
        <div class="icon-side">
          <span>Draw an icon. Cells painted with this colour show it once you zoom in.</span>
          <button class="btn" data-clear-icon>Back to flat colour</button>
        </div>
      </div>`;

    const paletteRows = doc.palette
      .map(
        (hex, i) => `
      <div class="palette-row" data-i="${i}">
        <input type="color" value="${hex}" />
        <span class="hex">${hex}</span>
        <button class="btn" data-icon ${i === 0 ? "disabled" : ""}
          title="${i === 0 ? "Icons are drawn on this colour, so it stays flat" : "Draw an icon for this colour"}"></button>
        <button class="btn" data-remove data-danger title="Remove colour"
          ${doc.palette.length <= MIN_COLORS ? "disabled" : ""}>
          ${icon("x")}
        </button>
      </div>${i === iconEditing ? iconEditor : ""}`,
      )
      .join("");

    const modal = document.createElement("div");
    modal.className = "modal";
    modal.innerHTML = `
      <h2>${icon("cog")} Settings</h2>

      <div class="section-label">Palette (${doc.palette.length}/${MAX_COLORS})</div>
      <div class="palette-editor">${paletteRows}</div>
      <button class="btn add-color" data-add
        ${doc.palette.length >= MAX_COLORS ? "disabled" : ""}>
        ${icon("plus")} Add colour
      </button>

      <div class="section-label">Canvas size</div>
      <div class="size-row">
        <label>W <input type="number" data-dim="w" data-size="${doc.width}" min="${MIN_SIZE}" max="${MAX_SIZE}" value="${doc.width}"/></label>
        <label>H <input type="number" data-dim="h" data-size="${doc.height}" min="${MIN_SIZE}" max="${MAX_SIZE}" value="${doc.height}"/></label>
        <button class="btn" data-apply-size>${icon("grid")} Apply</button>
      </div>

      <div class="modal-actions">
        <button class="btn" data-close>Done</button>
      </div>
    `;

    modal.querySelectorAll(".palette-row").forEach((rowEl) => {
      const i = Number(rowEl.dataset.i);
      const input = rowEl.querySelector('input[type="color"]');
      const hexLabel = rowEl.querySelector(".hex");
      input.addEventListener("input", () => {
        hexLabel.textContent = input.value;
        handle.change((d) => {
          d.palette[i] = input.value;
        });
      });
      rowEl.querySelector("[data-icon]").addEventListener("click", () => {
        iconEditing = iconEditing === i ? null : i;
        renderModal();
      });
      rowEl.querySelector("[data-remove]").addEventListener("click", () => {
        if (getDoc().palette.length <= MIN_COLORS) return;
        iconEditing = null;
        removeColor(i);
        renderModal();
      });
    });

    // Icon editor: press a cell to flip it, drag to carry that on across
    // others. One cell per change, like paint, so two people's marks merge.
    const iconGrid = modal.querySelector(".icon-grid");
    if (iconGrid) {
      const pot = iconEditing;
      let drawing = null; // 1 or 0 while a drag is marking or erasing
      const mark = (e) => {
        const cell = e.target.closest(".icon-cell");
        if (!cell) return;
        const x = Number(cell.dataset.x);
        const y = Number(cell.dataset.y);
        handle.change((d) => setIconCell(d, pot, x, y, drawing));
      };
      iconGrid.addEventListener("pointerdown", (e) => {
        const cell = e.target.closest(".icon-cell");
        if (!cell) return;
        // a touch is captured by the cell it lands on; let go, so the drag
        // reaches the cells it moves over
        if (cell.hasPointerCapture(e.pointerId))
          cell.releasePointerCapture(e.pointerId);
        drawing = cell.hasAttribute("data-on") ? 0 : 1;
        mark(e);
      });
      iconGrid.addEventListener("pointermove", (e) => {
        if (drawing === null) return;
        if (e.buttons & 1) mark(e);
        else drawing = null;
      });
      const stop = () => (drawing = null);
      iconGrid.addEventListener("pointerup", stop);
      iconGrid.addEventListener("pointercancel", stop);
      modal.querySelector("[data-clear-icon]").addEventListener("click", () => {
        handle.change((d) => {
          if (d.icons && pot in d.icons) delete d.icons[pot];
        });
      });
    }

    modal.querySelector("[data-add]").addEventListener("click", () => {
      if (getDoc().palette.length >= MAX_COLORS) return;
      handle.change((d) => {
        d.palette.push("#000000");
      });
      renderModal();
    });

    modal.querySelector("[data-apply-size]").addEventListener("click", () => {
      const w = Number(modal.querySelector('[data-dim="w"]').value);
      const h = Number(modal.querySelector('[data-dim="h"]').value);
      run(() => resizeOp(w, h));
    });

    modal.querySelector("[data-close]").addEventListener("click", () => {
      showSettings = false;
      renderModal();
    });

    syncIcons(modal, doc);
    backdrop.append(modal);
    modalMount.append(backdrop);
  }

  // The icon buttons and the open icon editor, brought up to date in place
  // (an icon being drawn must not be rebuilt under the pointer).
  function syncIcons(modal, doc) {
    modal.querySelectorAll(".palette-row").forEach((rowEl, i) => {
      const btn = rowEl.querySelector("[data-icon]");
      btn.toggleAttribute("data-active", i === iconEditing);
      const src = tiles[i] ? tiles[i].toDataURL() : "";
      if (btn.dataset.src === src) return;
      btn.dataset.src = src;
      btn.innerHTML = src ? `<img alt="" src="${src}" />` : icon("shapes");
    });
    const editor = modal.querySelector(".icon-editor");
    if (!editor) return;
    const rows = doc.icons?.[iconEditing];
    editor.style.setProperty("--icon-bg", doc.palette[0]);
    editor.style.setProperty("--icon-fg", doc.palette[iconEditing]);
    editor.querySelectorAll(".icon-cell").forEach((cell) => {
      const on = rows?.[cell.dataset.y]?.[cell.dataset.x];
      cell.toggleAttribute("data-on", Boolean(on));
    });
    editor.querySelector("[data-clear-icon]").disabled = !rows;
  }

  // Bring the open modal up to date with the doc, in place. Rebuilding it
  // (renderModal) replaces the colour input a picker is attached to, which
  // closes the picker mid-drag, and resets a size someone is halfway through
  // typing, so that is kept for when the rows themselves change.
  function syncModal() {
    const modal = modalMount.querySelector(".modal");
    const doc = getDoc();
    const rows = modal ? modal.querySelectorAll(".palette-row") : [];
    if (!modal || rows.length !== doc.palette.length) return renderModal();
    const active = modal.getRootNode().activeElement;
    rows.forEach((rowEl, i) => {
      const input = rowEl.querySelector('input[type="color"]');
      // the one being edited is ahead of the doc, not behind it
      if (input !== active && input.value !== doc.palette[i])
        input.value = doc.palette[i];
      rowEl.querySelector(".hex").textContent = input.value;
    });
    syncIcons(modal, doc);
    for (const [dim, size] of [["w", doc.width], ["h", doc.height]]) {
      const input = modal.querySelector(`[data-dim="${dim}"]`);
      // only when the canvas itself changed size: an unapplied edit stays
      if (input.dataset.size !== String(size)) {
        input.dataset.size = size;
        if (input !== active) input.value = size;
      }
    }
  }

  function removeColor(index) {
    run(() => removeColorOp(index));
  }

  // Remove a palette colour and remap pixels that referenced it: its own
  // pixels become colour 0, and higher indices shift down by one. Its icon
  // goes with it, and the icons of the colours above move down too.
  function removeColorOp(index) {
    const doc = getDoc();
    const hex = doc.palette[index];
    const drawn = doc.icons?.[index];
    const iconRows = drawn ? drawn.map((row) => [...row]) : null; // for undo
    const orphans = new Set(); // "x,y" of pixels that were this colour
    handle.change((d) => {
      d.palette.splice(index, 1);
      if (d.icons && index in d.icons) delete d.icons[index];
      shiftIcons(d, index + 1, -1);
      const max = d.palette.length - 1;
      for (let y = 0; y < d.height; y++)
        for (let x = 0; x < d.width; x++) {
          let v = d.pixels[y][x];
          if (v === index) {
            orphans.add(`${x},${y}`);
            v = 0;
          } else if (v > index) v = v - 1;
          v = clamp(v, 0, max);
          if (d.pixels[y][x] !== v) d.pixels[y][x] = v;
        }
    });
    return () => insertColorOp(index, hex, orphans, iconRows);
  }

  // Inverse of removeColorOp. Every index at or above `index` shifts back up,
  // including pixels peers painted in the meantime, since those were painted
  // against the shorter palette. Orphans get their colour back if they're
  // still colour 0; one a peer has repainted keeps the peer's colour. Icons
  // move back up, and the colour's own icon returns.
  function insertColorOp(index, hex, orphans, iconRows) {
    handle.change((d) => {
      d.palette.splice(index, 0, hex);
      shiftIcons(d, index, 1);
      if (iconRows) {
        if (!d.icons) d.icons = {};
        d.icons[index] = iconRows.map((row) => [...row]);
      }
      for (let y = 0; y < d.height; y++)
        for (let x = 0; x < d.width; x++) {
          const v = d.pixels[y][x];
          let next = v;
          if (v === 0 && orphans.has(`${x},${y}`)) next = index;
          else if (v >= index) next = v + 1;
          if (next !== v) d.pixels[y][x] = next;
        }
    });
    return () => removeColorOp(index);
  }

  // ============================================================
  // Sync
  // ============================================================
  function render() {
    drawCanvas();
    renderPalette();
    renderToolbar();
    renderModal();
  }
  render();

  const onChange = () => {
    drawCanvas();
    renderPalette();
    if (showSettings) syncModal();
  };
  handle.on("change", onChange);

  const ro = new ResizeObserver(() => relayout());
  ro.observe(stage);

  return () => {
    handle.off("change", onChange);
    ro.disconnect();
    root.remove();
    style.remove();
  };
}
