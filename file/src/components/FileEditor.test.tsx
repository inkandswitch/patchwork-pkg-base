import {afterEach, beforeAll, describe, it, expect, vi} from "vitest"
import {render} from "solid-js/web"
import {Repo, initSubduction} from "@automerge/automerge-repo"
import {FileEditor} from "./FileEditor"

// The host's tool registry, as much of it as File uses. (The real package
// imports modules that only the host's import map has.)
const registry = vi.hoisted(() => {
	const tools = new Map<string, {id: string}>()
	const listeners = new Set<() => void>()
	const changed = () => listeners.forEach(listener => listener())
	return {
		filter: (keep: (tool: {id: string}) => boolean) => [...tools.values()].filter(keep),
		on(_event: "changed", listener: () => void) {
			listeners.add(listener)
			return () => listeners.delete(listener)
		},
		set(tool: {id: string}) {
			tools.set(tool.id, tool)
			changed()
		},
		clear() {
			tools.clear()
			changed()
		},
	}
})
vi.mock("@inkandswitch/patchwork-plugins", () => ({getRegistry: () => registry}))

const svgEditor = {id: "svg-editor", supportedDatatypes: ["file"], extensions: ["svg"]}

let repo: Repo
beforeAll(async () => {
	await initSubduction()
	repo = new Repo()
})

const cleanups: (() => void)[] = []
afterEach(() => {
	for (const cleanup of cleanups.splice(0)) cleanup()
	registry.clear()
})

/** File, showing a new file doc, inside `parent`. */
function open(extension: string, content: unknown, parent: Element = document.body) {
	const handle = repo.create<any>({name: "a", extension, mimeType: "", content})
	const element = Object.assign(document.createElement("patchwork-view"), {repo})
	parent.append(element)
	const dispose = render(() => <FileEditor handle={handle} element={element as any} />, element)
	cleanups.push(dispose, () => element.remove())
	return {handle, element}
}

/** What File is showing, once it has the doc. */
async function shown(element: Element) {
	await expect.poll(() => element.textContent !== "Loading...").toBe(true)
	// Solid gives a custom element its props as properties.
	const nested = element.querySelector("patchwork-view") as {toolId?: string} | null
	if (nested) return `tool ${nested.toolId}`
	if (element.querySelector(".cm-editor")) return "text"
	if (element.querySelector("img")) return "image"
	return element.textContent
}

describe("FileEditor", () => {
	it("shows a file in one of its own viewers", async () => {
		expect(await shown(open("txt", "hello").element)).toBe("text")
		expect(await shown(open("png", new Uint8Array([0, 1, 2, 255])).element)).toBe("image")
		expect(await shown(open("bin", new Uint8Array([0, 1, 2, 255])).element)).toContain("No preview")
	})

	it("hands a file to an installed tool that claims it, when the tool arrives", async () => {
		const {handle, element} = open("svg", "<svg/>")
		expect(await shown(element)).toBe("text")
		registry.set(svgEditor)
		await expect.poll(() => shown(element)).toBe("tool svg-editor")
		expect((element.querySelector("patchwork-view") as any).docUrl).toBe(handle.url)
	})

	it("moves a file to another view when what it is changes", async () => {
		registry.set(svgEditor)
		const {handle, element} = open("txt", "<svg/>")
		expect(await shown(element)).toBe("text")
		handle.change((doc: any) => void (doc.extension = "svg"))
		await expect.poll(() => shown(element)).toBe("tool svg-editor")
	})

	it("keeps the view it has while the file is edited and other tools load", async () => {
		const {handle, element} = open("txt", "hello")
		expect(await shown(element)).toBe("text")
		const editor = element.querySelector(".cm-editor")
		handle.change((doc: any) => void (doc.content = "hello there"))
		registry.set(svgEditor)
		await expect.poll(() => element.textContent).toContain("hello there")
		expect(element.querySelector(".cm-editor")).toBe(editor)
	})

	it("doesn't hand a file to a tool it is already inside", async () => {
		registry.set(svgEditor)
		// what a tool that wraps File's editor makes
		const wrapper = document.createElement("patchwork-view")
		wrapper.setAttribute("tool-id", "svg-editor")
		document.body.append(wrapper)
		cleanups.push(() => wrapper.remove())
		expect(await shown(open("svg", "<svg/>", wrapper).element)).toBe("text")
	})
})
