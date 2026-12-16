// Which view opens a file.
//
// File's own viewers (components/viewers.tsx) and the installed tools for
// `file` docs each say what they open. A tool says it on its registry entry:
//
//   {type: "patchwork:tool", id: "svg-editor", supportedDatatypes: ["file"],
//    extensions: ["svg"], ...}
//
// A file is several kinds of thing at once, the most particular first:
//
//   logo.svg   .svg   image/svg+xml   image/*   */*
//
// and the viewer that names the earliest of them opens it. File's own viewers
// name media types only, so a tool that names an extension comes before them.

import {
	isBinaryFileDoc,
	isImmutableStringFileDoc,
	isTextBytesFileDoc,
	isTextFileDoc,
} from "./datatype"
import {mimeTypeOf} from "./mime-types"
import type {FileDoc} from "./types"

export type Viewer = {
	id: string
	// Extensions, lower-case and without the dot: ["svg"].
	extensions?: string[]
	// Media types, or families of them: ["application/pdf"], ["image/*"], ["*/*"].
	mimeTypes?: string[]
	// How the content has to be stored for it. Left out: either way.
	reads?: ("text" | "bytes")[]
}

/** What the file is, the most particular first. */
export function kindsOf(doc: Pick<FileDoc, "extension" | "mimeType">): string[] {
	const ext = (doc.extension ?? "").replace(/^\./, "").toLowerCase()
	// The type the extension stands for comes before the one the doc carries,
	// which is often a guess (a browser calls a .ts file video/mp2t).
	const types = [mimeTypeOf(ext), doc.mimeType?.toLowerCase()].filter(
		(type): type is string => !!type
	)
	const families = types.map(type => type.replace(/\/.*/, "/*"))
	return [...new Set([ext && `.${ext}`, ...types, ...families, "*/*"])].filter(
		Boolean
	)
}

/** How the content is stored. Bytes that are text can be read either way. */
function formsOf(doc: FileDoc): string[] {
	if (isBinaryFileDoc(doc)) {
		return isTextBytesFileDoc(doc) ? ["bytes", "text"] : ["bytes"]
	}
	return isTextFileDoc(doc) || isImmutableStringFileDoc(doc) ? ["text"] : []
}

// A tool's registry entry is another package's data.
const list = (value: unknown): string[] => (Array.isArray(value) ? value : [])

/** The viewer with the closest claim on the file; of equals, the first by id. */
export function choose<V extends Viewer>(
	doc: FileDoc,
	viewers: V[]
): V | undefined {
	const kinds = kindsOf(doc)
	const forms = formsOf(doc)
	// Where among the kinds a viewer's claim falls; -1 if it has none.
	const claim = (viewer: Viewer) => {
		if (viewer.reads && !list(viewer.reads).some(form => forms.includes(form))) {
			return -1
		}
		const names = [
			...list(viewer.extensions).map(ext => `.${ext}`),
			...list(viewer.mimeTypes),
		]
		return kinds.findIndex(kind => names.includes(kind))
	}
	return viewers
		.map(viewer => ({viewer, at: claim(viewer)}))
		.filter(({at}) => at >= 0)
		.sort((a, b) => a.at - b.at || a.viewer.id.localeCompare(b.viewer.id))[0]
		?.viewer
}
