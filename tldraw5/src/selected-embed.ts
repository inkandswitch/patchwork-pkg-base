import { react, type Editor, type TLShape } from "@tldraw/tldraw";
import type { PATCHWORK_DOC_SHAPE_TYPE } from "./PatchworkDocShape.tsx";

// (PatchworkDocShape.tsx's, which brings the whole host with it to import)
const EMBED: typeof PATCHWORK_DOC_SHAPE_TYPE = "patchwork-doc";

// Telling the host which embedded doc is selected on the canvas: a bubbling
// `patchwork:select-document` (see the selected-doc provider, which puts it
// after the open doc in `selected-doc`), `{ url, toolId }` while one embed and
// nothing else is selected, `{ url: null }` once it isn't.

export type SelectedEmbed = { url: string; toolId: string | null };

/** The embed `shapes` comes to, if it's one embed and nothing else. */
export function embedOf(shapes: readonly TLShape[]): SelectedEmbed | null {
  if (shapes.length !== 1) return null;
  const [shape] = shapes;
  if (shape.type !== EMBED) return null;
  const { docUrl, toolId } = shape.props as { docUrl: string; toolId: string };
  return docUrl ? { url: docUrl, toolId: toolId || null } : null;
}

const announce = (element: HTMLElement, detail: SelectedEmbed | { url: null }) =>
  element.dispatchEvent(
    new CustomEvent("patchwork:select-document", {
      detail,
      bubbles: true,
      composed: true,
    })
  );

/**
 * Announces from `element` the embed selected in `editor`, as it changes.
 * Gives back a cleanup that says nothing's selected any more, if it had said
 * something was.
 */
export function announceSelectedEmbed(editor: Editor, element: HTMLElement) {
  let said = "";
  const stop = react("announce the selected embed", () => {
    const embed = embedOf(editor.getSelectedShapes());
    const key = embed ? `${embed.url} ${embed.toolId ?? ""}` : "";
    if (key === said) return;
    said = key;
    announce(element, embed ?? { url: null });
  });
  return () => {
    stop();
    if (said) announce(element, { url: null });
  };
}
