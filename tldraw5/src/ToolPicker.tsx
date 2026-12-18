import { Fragment, useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import { packageKey, type PackageChoice } from "./tool-packages.ts";

// The view picker in a patchwork-doc shape's titlebar. One search box over
// the tools that open the doc (by id, whichever package wins it) and the
// packages that bring one; a package opens onto its tools, to take one from
// that package (a `<patchwork-view package-url>`). Typing a tool id, or a
// package's `automerge:` / http url, takes it as given, as doc-openwith and
// experiments/open-with do.

export type ToolChoice = { id: string; name: string };

/** What the shape shows the doc with: an empty `packageUrl` means by id. */
export type ViewChoice = { toolId: string; packageUrl: string };

export type Row = { kind: "tool"; tool: ToolChoice } | { kind: "package"; pkg: PackageChoice };

export type Action =
  | { kind: "pick"; choice: ViewChoice }
  | { kind: "open"; pkg: PackageChoice; url: string }
  | { kind: "read"; url: string }
  | null;

const has = (text: string, q: string) => text.toLowerCase().includes(q);

export function filterTools<T extends ToolChoice>(tools: T[], query: string): T[] {
  const q = query.trim().toLowerCase();
  if (!q) return tools;
  return tools.filter((t) => has(t.name, q) || has(t.id, q));
}

export function filterPackages(packages: PackageChoice[], query: string): PackageChoice[] {
  const q = query.trim().toLowerCase();
  if (!q) return packages;
  return packages.filter((p) => has(p.name, q) || has(p.key, q));
}

export const isPackageUrl = (text: string) => /^(automerge:|https?:\/\/)/.test(text);

/** The package `url` names, at whatever heads it pins. */
export function findPackage(packages: PackageChoice[], url: string): PackageChoice | undefined {
  if (!url) return undefined;
  const key = packageKey(url);
  return packages.find((p) => p.key === key);
}

export function topRows(tools: ToolChoice[], packages: PackageChoice[], query: string): Row[] {
  return [
    ...filterTools(tools, query).map((tool) => ({ kind: "tool" as const, tool })),
    ...filterPackages(packages, query).map((pkg) => ({ kind: "package" as const, pkg })),
  ];
}

const pick = (toolId: string, packageUrl: string): Action => ({
  kind: "pick",
  choice: { toolId, packageUrl },
});

/**
 * What Enter does at the top: the highlighted row, or else what was typed: a
 * package url opens that package, from the database if it has it and
 * otherwise read from the url; anything else is a tool id.
 */
export function chooseAtTop(
  rows: Row[],
  highlighted: number,
  query: string,
  packages: PackageChoice[],
): Action {
  const row = rows[highlighted];
  if (row) return row.kind === "tool" ? pick(row.tool.id, "") : { kind: "open", pkg: row.pkg, url: row.pkg.key };
  const q = query.trim();
  if (!q) return null;
  if (!isPackageUrl(q)) return pick(q, "");
  const pkg = findPackage(packages, q);
  return pkg ? { kind: "open", pkg, url: q } : { kind: "read", url: q };
}

/**
 * What Enter does inside a package: the highlighted tool, or a typed tool id,
 * or with neither, the package's own tool for the doc (no tool id).
 */
export function chooseInPackage(tools: ToolChoice[], highlighted: number, query: string, url: string): Action {
  const tool = tools[highlighted];
  return pick(tool?.id ?? query.trim(), url);
}

/** The button's text, and whether it names something the picker knows. */
export function describeChoice(
  tools: ToolChoice[],
  packages: PackageChoice[],
  { toolId, packageUrl }: ViewChoice,
): { label: string; title: string; known: boolean } {
  if (packageUrl) {
    const pkg = findPackage(packages, packageUrl);
    const tool = pkg?.tools.find((t) => t.id === toolId);
    const from = pkg?.name ?? packageUrl;
    const pinned = packageUrl.includes("#") ? " (pinned)" : "";
    return {
      label: toolId ? `${tool?.name ?? toolId} · ${from}` : from,
      title: `${toolId || "Its tool for this doc"} from ${packageUrl}${pinned}`,
      known: !!pkg && (!toolId || !!tool),
    };
  }
  const tool = tools.find((t) => t.id === toolId) ?? (toolId ? undefined : tools[0]);
  return {
    label: tool?.name ?? (toolId || "Choose view"),
    title: tool ? "Choose view" : `Choose view (${toolId || "none"})`,
    known: !!tool,
  };
}

const rowStyle = (highlighted: boolean, current: boolean): CSSProperties => ({
  display: "flex",
  alignItems: "baseline",
  gap: "8px",
  width: "100%",
  padding: "5px 10px",
  border: "none",
  borderRadius: "4px",
  background: highlighted
    ? "var(--color-muted-1, #f3f4f6)"
    : current
      ? "var(--color-selected, #e8f0fe)"
      : "transparent",
  cursor: "pointer",
  fontSize: "12px",
  color: "var(--color-text, #374151)",
  textAlign: "left",
  whiteSpace: "nowrap",
});

type Inside = { pkg: PackageChoice; url: string; status?: "loading" | string };

const muted: CSSProperties = { color: "var(--color-text-3, #9ca3af)" };

const hint: CSSProperties = { ...muted, padding: "5px 10px", fontSize: "12px", whiteSpace: "nowrap" };

const sectionLabel: CSSProperties = {
  ...muted,
  padding: "6px 10px 2px",
  fontSize: "10px",
  fontWeight: 600,
  letterSpacing: "0.06em",
  textTransform: "uppercase",
};

export function ToolPicker({
  tools,
  packages,
  value,
  onChange,
  readPackage,
}: {
  tools: ToolChoice[];
  packages: PackageChoice[];
  value: ViewChoice;
  onChange: (choice: ViewChoice) => void;
  /** The tools for this doc in a package the database doesn't have. */
  readPackage?: (url: string) => Promise<PackageChoice>;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [highlighted, setHighlighted] = useState(0);
  // The package whose tools are showing, and the url to take them from (its
  // key, or a pasted url pinning heads), and while a pasted one is being read,
  // that, or why it couldn't be.
  const [inside, setInside] = useState<Inside | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const { label, title, known } = describeChoice(tools, packages, value);
  const currentPackage = findPackage(packages, value.packageUrl);
  const rows = inside ? [] : topRows(tools, packages, query);
  const insideTools = inside ? filterTools(inside.pkg.tools, query) : [];
  const count = inside ? insideTools.length : rows.length;

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setHighlighted(0);
    setInside(null);
    inputRef.current?.focus();
    const close = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("pointerdown", close, true);
    return () => window.removeEventListener("pointerdown", close, true);
  }, [open]);

  useEffect(() => {
    listRef.current?.querySelector("[data-highlight]")?.scrollIntoView({ block: "nearest" });
  }, [highlighted, inside]);

  const enter = (next: Inside | null) => {
    setInside(next);
    setQuery("");
    setHighlighted(0);
  };

  const read = (url: string) => {
    const pkg = { key: packageKey(url), name: url, tools: [] };
    enter({ pkg, url, status: "loading" });
    readPackage!(url).then(
      (pkg) => setInside((now) => (now?.url === url ? { pkg, url } : now)),
      (err: unknown) =>
        setInside((now) =>
          now?.url === url ? { pkg, url, status: err instanceof Error ? err.message : String(err) } : now,
        ),
    );
  };

  const act = (action: Action) => {
    if (!action) return;
    if (action.kind === "open") return enter({ pkg: action.pkg, url: action.url });
    if (action.kind === "read" && readPackage) return read(action.url);
    setOpen(false);
    onChange(action.kind === "read" ? { toolId: "", packageUrl: action.url } : action.choice);
  };

  // A row is picked on pointerdown, before tldraw can take the pointer; the
  // input keeps focus.
  const onRow = (action: Action) => (e: ReactPointerEvent) => {
    e.stopPropagation();
    e.preventDefault();
    act(action);
  };

  const firstPackage = rows.findIndex((r) => r.kind === "package");

  return (
    <div ref={rootRef} style={{ position: "relative", flexShrink: 0 }}>
      <button
        type="button"
        title={title}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        onPointerDown={(e) => e.stopPropagation()}
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: "4px",
          maxWidth: "200px",
          padding: "2px 8px",
          border: "1px solid var(--color-divider, #e5e7eb)",
          borderRadius: "9999px",
          background: "var(--color-panel, #fff)",
          cursor: "pointer",
          fontSize: "11px",
          fontWeight: 500,
          fontFamily: known ? "inherit" : "monospace",
          color: "var(--color-text-1, #4b5563)",
          whiteSpace: "nowrap",
        }}
      >
        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{label}</span>
        <svg width="8" height="8" viewBox="0 0 8 8" style={{ opacity: 0.6, flexShrink: 0 }}>
          <path
            d="M1 2.5 4 5.5 7 2.5"
            stroke="currentColor"
            strokeWidth="1.5"
            fill="none"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>

      {open && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          style={{
            position: "absolute",
            top: "100%",
            right: 0,
            marginTop: "4px",
            background: "var(--color-panel, #fff)",
            border: "1px solid var(--color-divider, #e5e7eb)",
            borderRadius: "6px",
            boxShadow: "0 4px 12px rgba(0,0,0,0.12)",
            minWidth: "220px",
            maxWidth: "320px",
            overflow: "hidden",
            zIndex: 10000,
          }}
        >
          {inside && (
            <button
              type="button"
              title="Back to every tool"
              onPointerDown={(e) => {
                e.stopPropagation();
                e.preventDefault();
                enter(null);
              }}
              style={{
                ...rowStyle(false, false),
                borderRadius: 0,
                borderBottom: "1px solid var(--color-divider, #e5e7eb)",
                fontWeight: 600,
              }}
            >
              <span>‹</span>
              <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{inside.pkg.name}</span>
              {inside.pkg.version && <span style={muted}>v{inside.pkg.version}</span>}
              {inside.url.includes("#") && <span style={muted}>pinned</span>}
            </button>
          )}
          <input
            ref={inputRef}
            value={query}
            placeholder={inside ? `Search ${inside.pkg.name}, or enter tool id…` : "Search, or enter tool id or package url…"}
            spellCheck={false}
            onChange={(e) => {
              setQuery(e.target.value);
              setHighlighted(0);
            }}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setHighlighted((i) => Math.min(i + 1, count - 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setHighlighted((i) => Math.max(i - 1, 0));
              } else if (e.key === "Enter") {
                e.preventDefault();
                act(
                  inside
                    ? chooseInPackage(insideTools, highlighted, query, inside.url)
                    : chooseAtTop(rows, highlighted, query, packages),
                );
              } else if (e.key === "ArrowRight" && !inside && rows[highlighted]?.kind === "package") {
                e.preventDefault();
                act(chooseAtTop(rows, highlighted, query, packages));
              } else if ((e.key === "Backspace" || e.key === "ArrowLeft") && inside && !query) {
                e.preventDefault();
                enter(null);
              } else if (e.key === "Escape") {
                setOpen(false);
              }
            }}
            style={{
              display: "block",
              width: "100%",
              padding: "6px 10px",
              border: "none",
              borderBottom: "1px solid var(--color-divider, #e5e7eb)",
              background: "transparent",
              fontSize: "12px",
              fontFamily: "inherit",
              color: "var(--color-text, #374151)",
              outline: "none",
              boxSizing: "border-box",
            }}
          />
          <div ref={listRef} style={{ maxHeight: "240px", overflowY: "auto", padding: "4px" }}>
            {inside
              ? insideTools.map((t, i) => (
                  <button
                    key={t.id}
                    type="button"
                    data-highlight={i === highlighted || undefined}
                    onPointerEnter={() => setHighlighted(i)}
                    onPointerDown={onRow(chooseInPackage(insideTools, i, "", inside.url))}
                    style={rowStyle(
                      i === highlighted,
                      currentPackage?.key === inside.pkg.key && value.toolId === t.id,
                    )}
                  >
                    <span>{t.name}</span>
                    {t.name !== t.id && <code style={{ ...muted, fontSize: "11px" }}>{t.id}</code>}
                  </button>
                ))
              : rows.map((row, i) => (
                  <Fragment key={`${row.kind} ${row.kind === "tool" ? row.tool.id : row.pkg.key}`}>
                    {i === firstPackage && <div style={sectionLabel}>From a package</div>}
                    <button
                      type="button"
                      data-highlight={i === highlighted || undefined}
                      title={row.kind === "package" ? row.pkg.key : row.tool.id}
                      onPointerEnter={() => setHighlighted(i)}
                      onPointerDown={onRow(chooseAtTop(rows, i, "", packages))}
                      style={rowStyle(
                        i === highlighted,
                        row.kind === "tool"
                          ? !value.packageUrl && value.toolId === row.tool.id
                          : currentPackage?.key === row.pkg.key,
                      )}
                    >
                      {row.kind === "tool" ? (
                        <span>{row.tool.name}</span>
                      ) : (
                        <>
                          <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{row.pkg.name}</span>
                          {row.pkg.version && <span style={muted}>v{row.pkg.version}</span>}
                          <span style={{ ...muted, marginLeft: "auto" }}>
                            {row.pkg.tools.length} ›
                          </span>
                        </>
                      )}
                    </button>
                  </Fragment>
                ))}
            {inside?.status === "loading" ? (
              <div style={hint}>Reading the package…</div>
            ) : inside?.status ? (
              <div style={{ ...hint, whiteSpace: "normal" }}>Couldn't read it: {inside.status}</div>
            ) : null}
            {!count && query.trim() && (
              <div style={hint}>
                Enter to {!inside && isPackageUrl(query.trim()) ? "open the package " : "use "}
                <code>{query.trim()}</code>
              </div>
            )}
            {!count && !query.trim() && inside && inside.status !== "loading" && (
              <div style={hint}>Enter to use its own tool for this doc</div>
            )}
            {!count && !query.trim() && !inside && <div style={hint}>Nothing here opens this doc</div>}
          </div>
        </div>
      )}
    </div>
  );
}
