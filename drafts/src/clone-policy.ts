import {
  parseAutomergeUrl,
  stringifyAutomergeUrl,
  type AutomergeUrl,
} from "@automerge/automerge-repo/slim";

// HACK: deciding which documents the draft machinery must never treat as
// draft content.
//
// The overlay forks *every* document resolved beneath it so edits stay scoped
// to the draft. But some docs pulled through the overlay are app-global rather
// than part of the document being drafted: the account doc (read by the context
// sidebar, which renders inside the overlay), contact docs (resolved per
// comment author) and per-account tool storage (read by tools rendered inside
// the overlay). Forking those branches global state — account config, user
// profiles, a tool's settings — into a draft, which is wrong and could even
// merge back into main.
//
// A document can also say so itself: one whose `@patchwork` object has
// `draftContent: false` belongs to a person or the app rather than to any
// document, and is never forked. That lets a package keep its own docs out of
// drafts without its type names being listed here.
//
// The same rule decides main's members in `draft:list`, so the docs listed
// there match the docs a draft would actually fork.
//
// The principled fix is to know which documents actually belong to the draft
// and fork only those — nothing should be treated as draft content just because
// it was resolved beneath the overlay. Until we have that notion of draft
// membership we invert the problem with a blunt skip-list and an opt-out
// marker: the list bakes app-level datatype names into otherwise-generic
// machinery, and both rely on each doc carrying a matching `@patchwork`.
const SKIPPED_DATATYPES: ReadonlySet<string> = new Set([
  "account",
  "contact",
  "draft",
  "change-group",
  // Legacy marker retained while existing ChangeGroupDocs are migrated.
  "change-group-cache",
  "patchwork:tool-storage",
]);

// Whether a doc with this `@patchwork` object is draft content: forked onto a
// draft, and listed among main's members.
export function isDraftContent(
  patchwork: { type?: string; draftContent?: boolean } | undefined
): boolean {
  if (patchwork?.draftContent === false) return false;
  const type = patchwork?.type;
  return type == null || !SKIPPED_DATATYPES.has(type);
}

// Reduce a url to its bare document identity by stripping any path/heads
// suffix, so urls arriving from different traversals dedupe to the same key.
export function canonicalUrl(url: AutomergeUrl): AutomergeUrl {
  const { documentId } = parseAutomergeUrl(url);
  return stringifyAutomergeUrl({ documentId });
}
