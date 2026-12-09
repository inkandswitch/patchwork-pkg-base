import {createMemo} from "solid-js"
import type {FileDoc} from "../types"
import {isBinaryFileDoc} from "../datatype"

export function VideoFileViewer(props: {doc: FileDoc}) {
	const videoUrl = createMemo(() => {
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
			{videoUrl() ? (
				<video
					src={videoUrl()}
					controls
					style={{
						"max-width": "100%",
						"max-height": "100%",
						"object-fit": "contain",
					}}
				/>
			) : (
				<div
					style={{
						background: "var(--editor-fill)",
						color: "var(--editor-line)",
					}}>
					No video to play
				</div>
			)}
		</div>
	)
}
