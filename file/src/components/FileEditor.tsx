import {Show, createMemo, createSignal, onCleanup} from "solid-js"
import {Dynamic} from "solid-js/web"
import {
	useDocHandle,
	createDocumentProjection,
} from "solid-automerge"
import type {FileDoc} from "../types"
import {choose, type Viewer} from "../choose"
import {viewers} from "./viewers"
import {DocHandle} from "@automerge/automerge-repo/slim"
import {UnixFileEntry} from "@inkandswitch/patchwork-filesystem"
import {PatchworkViewElement} from "@inkandswitch/patchwork-elements"
import {getRegistry, type ToolDescription} from "@inkandswitch/patchwork-plugins"

// The installed tools for file docs and what each says it opens, kept current
// as packages load. A tool this view is already inside is left out, so that
// one which embeds File gets File's own viewer and not itself again.
function useTools(element: Element) {
	const inside = new Set<string | null>()
	let node: Node | null = element
	for (; node; node = node.parentNode ?? (node as ShadowRoot).host ?? null) {
		if (node instanceof Element && node.localName === "patchwork-view") {
			inside.add(node.getAttribute("tool-id"))
		}
	}
	const registry = getRegistry<ToolDescription & Viewer>("patchwork:tool")
	const tools = () =>
		registry.filter(
			tool => tool.supportedDatatypes?.includes("file") && !inside.has(tool.id)
		)
	const [current, setCurrent] = createSignal(tools())
	onCleanup(registry.on("changed", () => void setCurrent(tools())))
	return current
}

export function FileEditor(props: {
	handle: DocHandle<UnixFileEntry>
	element: PatchworkViewElement
}) {
	const handle = useDocHandle<FileDoc>(props.handle.url, props.element)
	const doc = createDocumentProjection<FileDoc>(() => handle.latest)
	const tools = useTools(props.element)

	// What opens the file: one of File's own components, or the id of an
	// installed tool. A memo, so the view is only made anew when that changes
	// (a tool arrives, the file is renamed) and not with every edit.
	const view = createMemo(() => {
		const file = doc()
		const chosen = file && choose<Viewer>(file, [...viewers, ...tools()])
		return viewers.find(viewer => viewer === chosen)?.component ?? chosen?.id
	})

	return (
		<Show when={doc()} fallback={"Loading..."}>
			<Show
				when={view()}
				keyed
				fallback={
					<div>
						No preview available for this file type
						<table>
							<tbody>
								<tr>
									<td>mimeType</td>
									<td>{doc()?.mimeType}</td>
								</tr>
							</tbody>
						</table>
					</div>
				}>
				{view =>
					typeof view === "string" ? (
						<patchwork-view doc-url={props.handle.url} tool-id={view} />
					) : (
						<Dynamic
							component={view}
							doc={doc()!}
							handle={props.handle}
							element={props.element}
						/>
					)
				}
			</Show>
		</Show>
	)
}
