import { useEffect, useState } from "react";
import * as filesystem from "@inkandswitch/patchwork-filesystem";
import type { PackageDatabase, PackageEntry, PluginView } from "@inkandswitch/patchwork-filesystem";

// The packages in the page's package database that bring a tool for a
// datatype, for the view picker to take a tool from a particular package (a
// `<patchwork-view package-url>`), as experiments/open-with does.

export type PackageTool = { id: string; name: string };

export type PackageChoice = {
  /** The package's url, without heads: what `package-url` follows. */
  key: string;
  name: string;
  version?: string;
  tools: PackageTool[];
};

type ToolView = PluginView & {
  name?: string;
  supportedDatatypes?: unknown;
  unlisted?: boolean;
  forTitleBar?: boolean;
};

const opens = (view: ToolView, type: string) =>
  [view.supportedDatatypes]
    .flat()
    .some((id) => typeof id === "string" && (id === "*" || id.toLowerCase() === type));

/** A package's name, as its package.json gives it. */
export function packageName(entry: PackageEntry): string {
  const json = entry.packageJson ?? {};
  const name = json.title ?? json.name;
  return typeof name === "string" && name ? name : entry.key;
}

/**
 * The packages that bring a tool opening `type`, each with those tools, by
 * name.
 */
export function packageChoices(views: ToolView[], type: string): PackageChoice[] {
  type = type.toLowerCase();
  const byKey = new Map<string, PackageChoice>();
  for (const view of views) {
    if (view.unlisted || view.forTitleBar || !opens(view, type)) continue;
    const entry = view.package;
    let choice = byKey.get(entry.key);
    if (!choice) {
      const version = entry.packageJson?.version;
      choice = {
        key: entry.key,
        name: packageName(entry),
        version: typeof version === "string" ? version : undefined,
        tools: [],
      };
      byKey.set(entry.key, choice);
    }
    if (!choice.tools.some((t) => t.id === view.id)) {
      choice.tools.push({ id: view.id, name: view.name || view.id });
    }
  }
  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);
  for (const choice of byKey.values()) choice.tools.sort(byName);
  return [...byKey.values()].sort(byName);
}

// Read through the namespace, so a host whose filesystem predates the package
// database leaves the list empty instead of failing to link the module.
const database = (filesystem as { packages?: PackageDatabase }).packages;

/** {@link packageChoices} for `type`, kept current as packages come and go. */
export function usePackageChoices(type: string): PackageChoice[] {
  const [choices, setChoices] = useState<PackageChoice[]>([]);
  useEffect(() => {
    if (!database || !type) {
      setChoices([]);
      return;
    }
    const update = () => setChoices(packageChoices(database.plugins("patchwork:tool"), type));
    update();
    const offs = [
      database.on("added", update),
      database.on("replaced", update),
      database.on("removed", update),
    ];
    return () => offs.forEach((off) => off());
  }, [type]);
  return choices;
}
