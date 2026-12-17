/**
 * `value` if it's really an array, otherwise undefined.
 *
 * The threepane config is an Automerge doc that any build or peer can write, so
 * a field typed as a list can hold something else for a while (an older shape,
 * or junk) until a later change sets it right. Read lists through this and
 * treat anything else as absent, rather than throwing, and don't overwrite it.
 */
export function asList<T>(value: T[] | null | undefined): T[] | undefined {
  return Array.isArray(value) ? value : undefined;
}
