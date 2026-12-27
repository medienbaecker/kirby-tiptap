import type { Ref } from "vue";
import type { Editor } from "@tiptap/vue-3";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { processPlainTextParagraphs } from "../utils/contentProcessing";
import { kirbytagsToText } from "../extensions/kirbytag";
import {
	containsAnchor,
	transformLinksToKirbyTags,
} from "../utils/pasteTransform";
import type { TiptapDocument, TiptapNode, KirbytagsMap } from "../types";

interface ContentProps {
	inline?: boolean;
	pretty?: boolean;
	format?: "json" | "markdown";
	kirbytagAttributes?: KirbytagsMap;
}

interface UseContentReturn {
	parseContent: (value: string | TiptapDocument) => TiptapDocument | string;
	emitContent: (editorInstance: Editor) => void;
	isEditorContent: (editorInstance: Editor, doc: TiptapDocument) => boolean;
}

const comparable = (editorInstance: Editor, doc: TiptapDocument): ProseMirrorNode => {
	const withoutRawMarks = (node: TiptapNode): TiptapNode => ({
		...node,
		...(node.marks ? { marks: node.marks.filter((mark) => mark.type !== "kirbytagRaw") } : {}),
		...(node.content ? { content: node.content.map(withoutRawMarks) } : {}),
	});

	return editorInstance.schema.nodeFromJSON(withoutRawMarks(doc as TiptapNode));
};

/**
 * Composable for managing Tiptap content parsing and emission
 */
export function useContent(
	props: ContentProps,
	emit: (event: string, value: { json: string }) => void,
	lastEmittedJson: Ref<string | null>,
	published: () => unknown
): UseContentReturn {
	let publishedCache: { source: string; node: ProseMirrorNode } | null = null;

	const publishedIfUnchanged = (editorInstance: Editor, json: string, content: TiptapDocument): string => {
		const source = published();
		if (typeof source !== "string" || source === "" || source === json) {
			return json;
		}

		try {
			if (publishedCache?.source !== source) {
				const doc = JSON.parse(source);
				if (doc?.type !== "doc") return json;
				publishedCache = { source, node: comparable(editorInstance, doc) };
			}
		} catch {
			return json;
		}

		return comparable(editorInstance, content).eq(publishedCache.node) ? source : json;
	};

	const isEditorContent = (editorInstance: Editor, doc: TiptapDocument): boolean =>
		comparable(editorInstance, kirbytagsToText(editorInstance.getJSON() as TiptapDocument)).eq(
			comparable(editorInstance, doc)
		);

	/**
	 * Parse content from various input formats
	 * Handles JSON strings, plain text with line breaks, and raw HTML
	 */
	const parseContent = (
		value: string | TiptapDocument
	): TiptapDocument | string => {
		// Handle non-string values (already parsed)
		if (typeof value !== "string") {
			return value ?? "";
		}

		try {
			const parsed = JSON.parse(value) as TiptapDocument;
			if (parsed?.type === "doc") return parsed;
		} catch {
			// Not JSON: a legacy plain-text value
		}

		if (props.format === "markdown") return value;

		// Plain text with double line breaks.
		// Runs on the raw value: the transform returns serialized HTML,
		// which this would turn into literal entities in a text node
		const processedContent = processPlainTextParagraphs(value);
		if (processedContent) {
			return processedContent;
		}

		// The schema has no link mark, so anchors must become KirbyTags
		// before ProseMirror parses them or their hrefs are dropped
		return containsAnchor(value)
			? transformLinksToKirbyTags(value, props.kirbytagAttributes)
			: value;
	};

	/**
	 * A lone empty paragraph is no content; any other lone node
	 * (heading, hr, registry atoms) is
	 */
	const isContentEmpty = ({ content: [first, ...rest] }: TiptapDocument): boolean =>
		rest.length === 0 && first.type === "paragraph" && !first.content?.length;

	/**
	 * Emits the editor content as JSON. Markdown fields are converted
	 * server-side by the field's save handler
	 */
	const emitContent = (editorInstance: Editor): void => {
		const content = kirbytagsToText(editorInstance.getJSON() as TiptapDocument);
		const json = isContentEmpty(content)
			? ""
			: JSON.stringify({ type: "doc", content: content.content, inline: props.inline }, null, props.pretty ? 2 : 0);

		lastEmittedJson.value = publishedIfUnchanged(editorInstance, json, content);
		emit("input", { json: lastEmittedJson.value });
	};

	return {
		parseContent,
		emitContent,
		isEditorContent,
	};
}
