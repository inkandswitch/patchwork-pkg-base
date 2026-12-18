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

type ToolView = {
  type?: string;
  id: string;
  name?: string;
  supportedDatatypes?: unknown;
  unlisted?: boolean;
  forTitleBar?: boolean;
};

const opens = (view: ToolView, type: string) =>
  [view.supportedDatatypes]
    .flat()
    .some((id) => typeof id === "string" && (id === "*" || id.toLowerCase() === type));

const listed = (view: ToolView, type: string) => !view.unlisted && !view.forTitleBar && opens(view, type);

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);

/** A package's name, as its package.json gives it, or else `fallback`. */
export function packageName(packageJson: Record<string, unknown> | undefined, fallback: string): string {
  const name = packageJson?.title ?? packageJson?.name;
  return typeof name === "string" && name ? name : fallback;
}

/** The tools in `plugins` that open `type`, once each, by name. */
export function toolsFor(plugins: ToolView[], type: string): PackageTool[] {
  type = type.toLowerCase();
  const tools = new Map<string, PackageTool>();
  for (const plugin of plugins) {
    if (plugin?.type !== "patchwork:tool" || !plugin.id || tools.has(plugin.id) || !listed(plugin, type)) continue;
    tools.set(plugin.id, { id: plugin.id, name: plugin.name || plugin.id });
  }
  return [...tools.values()].sort(byName);
}

/** The package a `package-url` names, at whatever heads it pins. */
export const packageKey = (url: string) => (url.startsWith("automerge:") ? url.split("#")[0] : url);

/**
 * The packages that bring a tool opening `type`, each with those tools, by
 * name.
 */
export function packageChoices(views: (ToolView & PluginView)[], type: string): PackageChoice[] {
  const byPackage = new Map<PackageEntry, ToolView[]>();
  for (const view of views) {
    byPackage.set(view.package, [...(byPackage.get(view.package) ?? []), view]);
  }
  return [...byPackage]
    .map(([entry, views]) => choiceOf(entry.key, entry.packageJson, toolsFor(views, type)))
    .filter((choice) => choice.tools.length)
    .sort(byName);
}

function choiceOf(key: string, packageJson: Record<string, unknown> | undefined, tools: PackageTool[]): PackageChoice {
  const version = packageJson?.version;
  return {
    key,
    name: packageName(packageJson, key),
    version: typeof version === "string" ? version : undefined,
    tools,
  };
}

// Read through the namespace, so a host whose filesystem predates the package
// database leaves the list empty instead of failing to link the module.
const fs = filesystem as Partial<typeof filesystem>;
const database = fs.packages as PackageDatabase | undefined;

/**
 * The tools for `type` in the package at `url`, one the database may not have
 * (a pasted `package-url`). Its manifest is read first, which runs none of its
 * code; a package without one is imported, as `<patchwork-view package-url>`
 * would import it to show its tool anyway.
 */
export async function readPackageTools(url: string, type: string): Promise<PackageChoice> {
  if (!fs.readPluginManifest || !fs.importPackageWithJson) {
    throw new Error("this page can't read packages");
  }
  const [manifest, json] = await Promise.all([
    fs.readPluginManifest(url).catch(() => undefined),
    fs.readPackageJson?.(url).catch(() => undefined),
  ]);
  const imported = manifest ? undefined : await fs.importPackageWithJson(url);
  const plugins = manifest?.plugins ?? imported?.plugins;
  if (!plugins) throw new Error("it doesn't export any plugins");
  const packageJson = json?.packageJson ?? imported?.package?.packageJson;
  return choiceOf(packageKey(url), packageJson, toolsFor(plugins as ToolView[], type));
}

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
