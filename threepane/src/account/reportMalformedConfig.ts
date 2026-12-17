/** Every field of the threepane config doc that should hold a list. */
const LIST_PATHS = [
  "sidebar.widgets",
  "doctitle.tools",
  "doctitle.hidden",
  "tray",
  "trayRemoved",
  "context.added",
  "context.removed",
  "context.hidden",
];

/** What to put back in a parent field that isn't an object. */
const EMPTY_PARENT: Record<string, string> = {
  sidebar: "{ widgets: [] }",
  doctitle: "{ tools: [] }",
  context: "{}",
};

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export type ConfigProblem = { path: string; value: unknown; fix: string };

/**
 * The fields of `doc` that aren't the shape the frame expects, each with the
 * statement that would set it right inside a change on `d`. A list an older
 * build wrapped in an object (`tray: { tools: [...] }`) is unwrapped; anything
 * else becomes an empty list.
 */
export function findConfigProblems(doc: unknown): ConfigProblem[] {
  if (!isObject(doc)) return [];
  const problems: ConfigProblem[] = [];
  const seenParents = new Set<string>();
  for (const path of LIST_PATHS) {
    const [first, second] = path.split(".");
    if (second) {
      const parent = doc[first];
      if (parent === undefined || parent === null) continue;
      if (!isObject(parent)) {
        if (!seenParents.has(first)) {
          seenParents.add(first);
          problems.push({
            path: first,
            value: parent,
            fix: `d.${first} = ${EMPTY_PARENT[first]}`,
          });
        }
        continue;
      }
    }
    const value = second
      ? (doc[first] as Record<string, unknown>)[second]
      : doc[first];
    if (value === undefined || value === null || Array.isArray(value)) continue;
    const inner = isObject(value)
      ? Object.keys(value).find((key) => Array.isArray(value[key]))
      : undefined;
    problems.push({
      path,
      value,
      fix: inner
        ? `d.${path} = JSON.parse(JSON.stringify(d.${path}.${inner}))`
        : `d.${path} = []`,
    });
  }
  return problems;
}

/** A line to paste into the console (where the host exposes `repo`). */
export function migrateCommand(url: string, problems: ConfigProblem[]) {
  const fixes = problems.map((p) => p.fix).join("; ");
  return `(await repo.find(${JSON.stringify(url)})).change((d) => { ${fixes} })`;
}

const reported = new Set<string>();

/**
 * Log, once per doc and set of problems, any fields of the config doc at `url`
 * that aren't the shape the frame expects, and a console command that would
 * migrate them. Nothing is written: the frame renders around them, and a later
 * change from a peer may yet set them right.
 */
export function reportMalformedConfig(doc: unknown, url: string | undefined) {
  if (!url) return;
  const problems = findConfigProblems(doc);
  if (!problems.length) return;
  const key = url + JSON.stringify(problems);
  if (reported.has(key)) return;
  reported.add(key);
  console.error(
    `threepane: config doc ${url} isn't the shape this build expects, so these fields are being ignored:\n` +
      problems
        .map((p) => `  ${p.path}: ${JSON.stringify(p.value)}`)
        .join("\n") +
      `\nTo migrate it, run this in the console:\n  ${migrateCommand(url, problems)}`
  );
}
