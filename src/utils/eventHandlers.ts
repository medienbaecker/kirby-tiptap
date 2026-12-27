import type { Ref } from "vue";
import type { Editor } from "@tiptap/vue-3";
import type { EditorView } from "@tiptap/pm/view";
import type { Slice } from "@tiptap/pm/model";
import type { Transaction } from "@tiptap/pm/state";
import type { Panel, PanelHelpers } from "kirby-types";
import { validateInput, generateLinkTag, splitHref } from "./inputValidation";
import { processPlainTextParagraphs } from "./contentProcessing";
import { canInsertKirbyTag } from "../extensions/insertionGuards";
import { buildUploadOptions } from "./upload";
import { processKirbyTagApi, unsavableValue } from "./kirbyTags";
import type { UploadsConfig, EndpointsConfig, KirbytagsMap } from "../types";

interface Coordinates {
	pos: number;
	inside?: number;
}

const isOnlyFileNames = (text: string, files: FileList): boolean => {
	const names = Array.from(files, (file) => file.name.normalize());

	return text.normalize().split(/[\r\n]+/).every((line) => !line || names.includes(line));
};

/**
 * Handles paste events in the editor
 */
export function createPasteHandler(
	editorRef: Ref<Editor | null>,
	allowedTypes: string[] = [],
	panel: Panel,
	endpoints: EndpointsConfig | undefined,
	uploads: UploadsConfig | false | undefined,
	tags: KirbytagsMap | undefined
): (view: EditorView, event: ClipboardEvent, slice: Slice) => boolean | void {
	return (view, event) => {
		// Don't generate KirbyTags in forbidden contexts
		if (!canInsertKirbyTag(view.state)) return false;

		const files = event.clipboardData?.files;
		const plainText = (event.clipboardData?.getData("text/plain") || "").trim();
		if (uploads && files?.length && isOnlyFileNames(plainText, files)) {
			uploadFiles(editorRef, view.state.selection, files, endpoints, uploads, panel);
			return true;
		}

		const selection = view.state.selection;
		const selectedText = !selection.empty
			? view.state.doc.textBetween(selection.from, selection.to, "\n")
			: "";

		// Selected text with link Kirbytag generation
		if (selectedText && !selectedText.includes("\n") && validateInput(selectedText, allowedTypes).type === "unknown") {
			const validation = validateInput(plainText, allowedTypes);
			if (validation.type !== "unknown") {
				const { type, mainValue } = splitHref(validation.href);
				const unsavable = unsavableValue(
					type,
					{ href: mainValue, text: selectedText },
					{ href: { label: panel.t("link") }, text: { label: panel.t("link.text") } },
					tags
				);
				if (unsavable) {
					panel.notification.error(unsavable);
					event.preventDefault();
					return true;
				}

				const kirbyTag = generateLinkTag({
					href: validation.href,
					text: selectedText,
				});

				editorRef.value
					?.chain()
					.focus()
					.insertContentAt(selection, { type: "text", text: kirbyTag })
					.run();

				event.preventDefault();
				return true;
			}
		}

		// HTML content
		const htmlContent = event.clipboardData?.getData("text/html") || "";
		if (htmlContent.trim()) {
			return false;
		}

		// Plain text with double line breaks? Create paragraphs
		const content = processPlainTextParagraphs(plainText);
		if (content) {
			editorRef.value?.commands.insertContent(content.content?.length === 1 ? content.content[0].content ?? [] : content);
			event.preventDefault();
			return true;
		}

		return false;
	};
}

/**
 * Handles text drop operations (pages, files) with API-based UUID conversion
 */
export async function handleTextDrop(
	editorRef: Ref<Editor | null>,
	coordinates: Coordinates,
	dragText: string,
	endpoints: EndpointsConfig | null = null,
	panel: Panel | null = null
): Promise<void> {
	const editor = editorRef.value;
	let pos = coordinates.pos;
	const follow = ({ transaction, appendedTransactions }: { transaction: Transaction; appendedTransactions: Transaction[] }) => {
		pos = [transaction, ...appendedTransactions].reduce((position, { mapping }) => mapping.map(position), pos);
	};

	// Process dragText through API for UUID conversion
	editor?.on("transaction", follow);
	let content = await processKirbyTagApi(dragText, endpoints, panel);
	editor?.off("transaction", follow);

	const prevChar = pos > 0 ? editor?.state.doc.textBetween(pos - 1, pos) : "";
	const nextChar = editor?.state.doc.textBetween(pos, Math.min(pos + 1, editor.state.doc.content.size));
	const needsSpace = prevChar && prevChar !== " ";

	content = needsSpace ? " " + content : content;
	if (/[\p{L}\p{N}]/u.test(nextChar ?? "")) content += " ";

	editor
		?.chain()
		.focus()
		.insertContentAt(pos, { type: "text", text: content })
		.unsetAllMarks()
		.run();
}

/**
 * Creates drop handler for the editor
 * Handles drag and drop operations from Kirby panel and file uploads
 */
export function createDropHandler(
	editorRef: Ref<Editor | null>,
	panel: Panel,
	helper: PanelHelpers | null,
	endpoints: EndpointsConfig | undefined,
	uploads: UploadsConfig | false | undefined
): (view: EditorView, event: DragEvent, slice: Slice, moved: boolean) => boolean {
	return (view, event, slice, moved) => {
		const isUpload = helper?.isUploadEvent?.(event) === true;

		if (!moved && (panel.drag.type === "text" || isUpload)) {
			const coordinates = view.posAtCoords({
				left: event.clientX,
				top: event.clientY,
			});

			if (!coordinates) return false;

			// Don't insert KirbyTags in forbidden contexts
			if (!canInsertKirbyTag(view.state, coordinates.pos)) return true;

			if (panel.drag.type === "text") {
				// Process the dragText according to UUID configuration
				const dragText = panel.drag.data as unknown as string;
				handleTextDrop(
					editorRef,
					coordinates,
					dragText,
					endpoints || null,
					panel
				);
			} else if (event.dataTransfer?.files.length) {
				uploadFiles(
					editorRef,
					coordinates.pos,
					event.dataTransfer.files,
					endpoints,
					uploads,
					panel
				);
			}

			return true;
		}
		return false;
	};
}

/**
 * Uploads dropped or pasted files through Kirby's upload dialog and inserts their tags at the position
 */
function uploadFiles(
	editorRef: Ref<Editor | null>,
	position: number | { from: number; to: number },
	files: FileList,
	endpoints: EndpointsConfig | undefined,
	uploads: UploadsConfig | false | undefined,
	panel: Panel
): void {
	if (!uploads || !endpoints?.field) return;

	const editor = editorRef.value;
	if (!editor) return;

	const { from, to } = editor.state.selection;
	const dropPosition = position;
	const restore = () => editor.commands.setTextSelection({ from, to });

	const options = buildUploadOptions(endpoints, uploads as UploadsConfig, panel, {
		cancel: restore,
		error: () => restore(),
		done: (tags) => {
			if (!tags.length) return;
			editor.chain().focus()
				.insertContentAt(dropPosition, { type: "text", text: tags.join(" ") })
				.unsetAllMarks()
				.run();
		},
	});

	panel.upload.open(files, options);
}
