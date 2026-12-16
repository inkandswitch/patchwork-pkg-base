import {createMemo} from "solid-js"
import type {FileDoc} from "../types"
import {isBinaryFileDoc} from "../datatype"

export function AudioFileViewer(props: {doc: FileDoc}) {
	const audioUrl = createMemo(() => {
		if (isBinaryFileDoc(props.doc)) {
			return URL.createObjectURL(
				new Blob([props.doc.content as BlobPart], {type: props.doc.mimeType})
			)
		}
		return undefined
	})

	return (
		<div
			style={{
				display: "flex",
				"align-items": "center",
				"justify-content": "center",
				height: "100%",
			}}>
			{audioUrl() ? (
				<audio src={audioUrl()} controls />
			) : (
				<div
					style={{
						background: "var(--editor-fill)",
						color: "var(--editor-line)",
					}}>
					No audio to play
				</div>
			)}
		</div>
	)
}
