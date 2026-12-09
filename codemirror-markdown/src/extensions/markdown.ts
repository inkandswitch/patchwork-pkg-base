/** CodeMirror Extensions */
import { completionKeymap } from "@codemirror/autocomplete";
import { defaultKeymap, indentWithTab } from "@codemirror/commands";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { foldKeymap, indentOnInput, indentUnit } from "@codemirror/language";
import { styleTags, tags } from "@lezer/highlight";
import { languages } from "@codemirror/language-data";
import { searchKeymap } from "@codemirror/search";
import { drawSelection, EditorView, keymap } from "@codemirror/view";

import { markdownFormattingKeymap } from "./formatting.ts";
import { taskCheckboxes } from "./tasks.ts";
import { tables } from "./tables.ts";
import { margin } from "./margin.ts";
import { headings } from "./headings.ts";
import { lists } from "./lists.ts";
import { moveListItems } from "./move.ts";
import { prefixes } from "./prefix.ts";
import { verticalMemory } from "./vertical.ts";
import { markdownZoom } from "./zoom.ts";
import { formattedCaret } from "./caret.ts";

/** Styles */
import { bareUrl, theme } from "../themes/markdown.ts";

// Undo/redo (`history()`/`historyKeymap`) is deliberately absent: the base
// editor (codemirror-base) owns it, so it can reset the stack when a scope
// swap re-points the doc handle (see codemirror-base's history extension).
// Adding a second `history()` here would keep the underlying singleton state
// field alive across that reset and break it.
export function markdownExtensions() {
  return [
    ...theme("sans"),
    indentOnInput(),
    markdownZoom,
    keymap.of([
      ...markdownFormattingKeymap,
      ...defaultKeymap,
      ...searchKeymap,
      ...foldKeymap,
      ...completionKeymap,
      indentWithTab,
    ]),
    EditorView.lineWrapping,
    // codemirror draws the selection, not the browser: Safari doesn't paint
    // the selection on lines drawn inside one that's already there, so
    // scrolling through a select-all left most of it looking unselected.
    drawSelection(),
    // GFM base: task lists, tables, strikethrough, autolinks.
    markdown({
      base: markdownLanguage,
      codeLanguages: languages,
      extensions: [bareUrls],
    }),
    taskCheckboxes,
    tables,
    margin,
    prefixes,
    verticalMemory,
    headings,
    lists,
    moveListItems,
    formattedCaret,
    indentUnit.of("    "),
  ];
}

/**
 * A url pasted on its own is a link, not code. Only the url *inside* link
 * syntax — `[text](url)`, `<url>`, `[ref]: url`, `![alt](url)` — is markup,
 * so only that keeps `tags.url` (and the code font the theme gives it).
 * Path rules outrank the plain `URL` rule lezer-markdown ships with.
 */
export const bareUrls = {
  props: [
    styleTags({
      URL: bareUrl,
      "Link/URL Image/URL Autolink/URL LinkReference/URL": tags.url,
    }),
  ],
};
