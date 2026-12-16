// File's own viewers, and what each opens. ../choose.ts picks among these and
// the installed tools by what they say; the order here means nothing.

import {Show, type Component} from "solid-js"
import type {DocHandle} from "@automerge/automerge-repo/slim"
import type {PatchworkViewElement} from "@inkandswitch/patchwork-elements"
import type {Viewer} from "../choose"
import {isTextFileDoc} from "../datatype"
import type {FileDoc} from "../types"
import {HTMLFileViewer} from "./HTMLFileViewer"
import {ImageFileViewer} from "./ImageFileViewer"
import {PDFFileViewer} from "./PDFFileViewer"
import {AudioFileViewer} from "./AudioFileViewer"
import {VideoFileViewer} from "./VideoFileViewer"
import {TextFileEditor} from "./TextFileEditor"
import {ReadOnlyTextViewer} from "./ReadOnlyTextViewer"

type Props = {
	doc: FileDoc
	handle: DocHandle<FileDoc>
	element: PatchworkViewElement
}

// Text is editable unless it's an ImmutableString, stored as bytes, or we were
// handed a read-only handle (e.g. a view of the file at some heads).
function TextFileViewer(props: Props) {
	return (
		<Show
			when={isTextFileDoc(props.doc) && !props.handle.isReadOnly()}
			fallback={<ReadOnlyTextViewer {...props} />}>
			<TextFileEditor {...props} />
		</Show>
	)
}

export const viewers: (Viewer & {component: Component<Props>})[] = [
	{id: "html", mimeTypes: ["text/html"], component: HTMLFileViewer},
	// Media is bytes. A media type on a file stored as text is a wrong guess (a
	// browser calls a .ts file video/mp2t) or markup (an SVG), and opens as text.
	{id: "image", mimeTypes: ["image/*"], reads: ["bytes"], component: ImageFileViewer},
	{id: "pdf", mimeTypes: ["application/pdf"], reads: ["bytes"], component: PDFFileViewer},
	{id: "audio", mimeTypes: ["audio/*"], reads: ["bytes"], component: AudioFileViewer},
	{id: "video", mimeTypes: ["video/*"], reads: ["bytes"], component: VideoFileViewer},
	// Anything that is text, whatever it says it is.
	{id: "text", mimeTypes: ["*/*"], reads: ["text"], component: TextFileViewer},
]
