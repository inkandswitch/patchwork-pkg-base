import {describe, expect, it} from "vitest"
import {ImmutableString} from "@automerge/automerge"
import {choose, kindsOf, type Viewer} from "./choose"
import {viewers} from "./components/viewers"
import type {FileDoc} from "./types"

const file = (extension: string, mimeType: string, content: unknown = "text") =>
	({name: "a", extension, mimeType, content}) as unknown as FileDoc
const binary = new Uint8Array([0, 1, 2, 255])
const utf8 = (text: string) => new TextEncoder().encode(text)

/** The id of what opens the file: one of File's own viewers, or a tool. */
const opens = (doc: FileDoc, tools: Viewer[] = []) =>
	choose(doc, [...viewers, ...tools])?.id

describe("kindsOf", () => {
	it("lists what a file is, the most particular first", () => {
		expect(kindsOf(file("svg", "image/svg+xml"))).toEqual([
			".svg",
			"image/svg+xml",
			"image/*",
			"*/*",
		])
	})

	it("puts the type the extension stands for before the one the doc carries", () => {
		expect(kindsOf(file("ts", "video/mp2t"))).toEqual([
			".ts",
			"text/typescript",
			"video/mp2t",
			"text/*",
			"video/*",
			"*/*",
		])
	})

	it("reads an extension the same with its dot or in capitals", () => {
		expect(kindsOf(file(".SVG", ""))).toEqual(kindsOf(file("svg", "")))
	})
})

describe("File's own viewers, with no tool installed", () => {
	it.each([
		["a page, by its extension", file("html", "text/plain"), "html"],
		["a page, by its media type", file("", "text/html"), "html"],
		["a picture", file("png", "application/octet-stream", binary), "image"],
		["a PDF", file("pdf", "", binary), "pdf"],
		["audio", file("mp3", "audio/mpeg", binary), "audio"],
		["video", file("mp4", "video/mp4", binary), "video"],
		["text", file("txt", "text/plain"), "text"],
		["text of no kind we know", file("k", "application/octet-stream"), "text"],
		["an ImmutableString", file("k", "", new ImmutableString("knit")), "text"],
		["a cloned one", file("k", "", structuredClone(new ImmutableString("knit"))), "text"],
		["text stored as bytes", file("txt", "text/plain", utf8("hello")), "text"],
		["TypeScript a browser called video/mp2t", file("ts", "video/mp2t"), "text"],
		["an SVG stored as text", file("svg", "image/svg+xml", "<svg/>"), "text"],
		["bytes of no kind we know", file("bin", "application/octet-stream", binary), undefined],
	])("open %s", (_, doc, viewer) => {
		expect(opens(doc)).toBe(viewer)
	})
})

describe("an installed tool", () => {
	const svgEditor = {id: "svg-editor", extensions: ["svg"]}

	it("opens the files whose extension it names, however they are stored", () => {
		expect(opens(file("svg", "image/svg+xml", "<svg/>"), [svgEditor])).toBe("svg-editor")
		expect(opens(file(".svg", "", utf8("<svg/>")), [svgEditor])).toBe("svg-editor")
		expect(opens(file("png", "image/png", binary), [svgEditor])).toBe("image")
	})

	it("that names a media type comes before File's viewer for the family", () => {
		const tool = {id: "png-tool", mimeTypes: ["image/png"]}
		expect(opens(file("png", "", binary), [tool])).toBe("png-tool")
		expect(opens(file("gif", "image/gif", binary), [tool])).toBe("image")
	})

	it("loses to one with a closer claim", () => {
		const tool = {id: "a-vector-tool", mimeTypes: ["image/svg+xml"]}
		expect(opens(file("svg", "", "<svg/>"), [tool, svgEditor])).toBe("svg-editor")
	})

	it("shares an equal claim by id, as the host does for a datatype", () => {
		const [a, b] = [{id: "a", extensions: ["svg"]}, {id: "b", extensions: ["svg"]}]
		expect(opens(file("svg", ""), [b, a])).toBe("a")
		expect(opens(file("svg", ""), [a, b])).toBe("a")
	})

	it("is passed over when it can't read the content as it is stored", () => {
		const tool = {id: "svg-text", extensions: ["svg"], reads: ["text" as const]}
		expect(opens(file("svg", "", "<svg/>"), [tool])).toBe("svg-text")
		expect(opens(file("svg", "", binary), [tool])).toBe("image")
	})

	it("that doesn't say what it opens is never chosen", () => {
		expect(opens(file("lean", "text/plain"), [{id: "lean"}])).toBe("text")
		const malformed = {id: "odd", extensions: "lean"} as unknown as Viewer
		expect(opens(file("lean", "text/plain"), [malformed])).toBe("text")
	})
})
