import { shallowRef, computed, onUnmounted, type Ref, type ComputedRef } from "vue";
import { Editor } from "@tiptap/vue-3";
import type { AnyExtension } from "@tiptap/core";
import type { EditorView } from "@tiptap/pm/view";
import type { Node as ProseMirrorNode, Schema, Slice } from "@tiptap/pm/model";
import {
	SoftHyphenCharacter,
	NonBreakingSpaceCharacter,
} from "../extensions/invisibles";
import type { ModelItem } from "../utils/items";
import { compileRegistry, withRegistry } from "../utils/registry";
import { buttonRegistry } from "../utils/buttonRegistry";
import { splitParagraphsAtBreakRuns, transformLinksToKirbyTags, wordListsToHtml } from "../utils/pasteTransform";
import { coreExtensions } from "../utils/coreExtensions";
import { tiptapContext } from "../utils/tiptapExports";
import type {
	TiptapDocument,
	ButtonItem,
	KirbytagsMap,
	RegistryField,
} from "../types";

const {
	fileDialog,
	highlights,
	inlineEnter,
	insertionGuards,
	invisibleCharacters,
	kirbytag,
	kirbytagRaw,
	linkDialog,
	rawSource,
	replacements,
	taskItem,
	taskList,
} = tiptapContext.extensions;

interface EditorProps extends RegistryField {
	buttons: ButtonItem[];
	inline?: boolean;
	format?: "json" | "markdown";
	kirbytagAttributes?: KirbytagsMap;
	label: string;
	required?: boolean;
	spellcheck?: boolean;
	disabled?: boolean;
	kirbytags?: boolean;
	kirbytagItems?: Record<string, ModelItem>;
}

interface EventHandlers {
	handlePaste: (
		view: EditorView,
		event: ClipboardEvent,
		slice: Slice
	) => boolean | void;
	handleDrop: (
		view: EditorView,
		event: DragEvent,
		slice: Slice,
		moved: boolean
	) => boolean | void;
}

interface UseEditorReturn {
	editor: Ref<Editor | null>;
	allowedButtons: ComputedRef<ButtonItem[]>;
	createEditor: (
		initialContent: TiptapDocument | string,
		eventHandlers: EventHandlers
	) => void;
}

// Object buttons configure a core button, so they must count as that button
const buttonName = (btn: ButtonItem): string =>
	typeof btn === "string" ? btn : "headings" in btn ? "headings" : btn.type;

const belowStickyToolbar = {
	get top() {
		return parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 5;
	},
	right: 5,
	bottom: 5,
	left: 5,
};

export function fitsSchema(schema: Schema, content: TiptapDocument | string): boolean {
	if (typeof content === "string") return true;

	try {
		schema.nodeFromJSON(content);
		return true;
	} catch {
		return false;
	}
}

/**
 * Composable for Tiptap editor configuration and management
 */
export function useEditor(
	props: EditorProps,
	onContentUpdate: (editor: Editor) => void,
	onEditorCreate: (editor: Editor) => void
): UseEditorReturn {
	// Use any for the ref to avoid deep type instantiation issues with Tiptap
	const editor = shallowRef<Editor | null>(null) as Ref<Editor | null>;

	/**
	 * Returns filtered buttons based on inline mode
	 */
	const allowedButtons = computed<ButtonItem[]>(() => {
		// Kirby's Markdown parser has no task list syntax, so the button
		// would produce content that renders as literal "[x]" on the frontend
		const buttons =
			props.format === "markdown"
				? props.buttons.filter((btn) => buttonName(btn) !== "taskList")
				: props.buttons;

		if (!props.inline) {
			return buttons;
		}

		const blockElements = [
			"headings",
			"codeBlock",
			"blockquote",
			"bulletList",
			"orderedList",
			"taskList",
			"image",
			"horizontalRule",
		];

		return buttons
			.filter((btn) => !blockElements.includes(buttonName(btn)))
			.filter((btn, i, arr) => btn !== "|" || (i !== arr.length - 1 && arr[i + 1] !== "|"))
			.filter((btn, i) => btn !== "|" || i !== 0);
	});

	/**
	 * Creates the Tiptap editor with all extensions and configurations
	 */
	const createEditor = (
		initialContent: TiptapDocument | string,
		eventHandlers: EventHandlers
	) => {
		try {
			const { extensions: registryExtensions, buttons: registryButtons } =
				compileRegistry(props);
			if (registryButtons.length > 0) {
				buttonRegistry.registerRegistryButtons(registryButtons);
			}

			const isMarkdown = props.format === "markdown";
			const stored = [...JSON.stringify(initialContent).matchAll(/"type":"(\w+)"/g)].map(([, type]) => type);

			const builtIns: AnyExtension[] = [
				...coreExtensions(allowedButtons.value.map(buttonName), stored),
				highlights.configure({
					kirbytagAttributes: props.kirbytagAttributes,
					endpoints: props.endpoints,
				}),
				invisibleCharacters.configure({
					injectCSS: false,
					builders: [
						new SoftHyphenCharacter(),
						new NonBreakingSpaceCharacter(),
					],
				}),
				replacements,
				insertionGuards.configure({ format: props.format, kirbytagAttributes: props.kirbytagAttributes }),
				linkDialog.configure({
					endpoints: props.endpoints,
					format: props.format,
					links: props.links,
					kirbytagAttributes: props.kirbytagAttributes,
				}),
				fileDialog.configure({
					endpoints: props.endpoints,
					format: props.format,
					files: props.files,
					kirbytagAttributes: props.kirbytagAttributes,
					uploads: props.uploads,
				}),
			];

			// Markdown fields need the schema nodes even without the button,
			// so stored JSON task lists load and survive saves
			if (
				allowedButtons.value.some((btn) => buttonName(btn) === "taskList") ||
				props.format === "markdown" ||
				stored.includes("taskList")
			) {
				builtIns.push(
					taskList,
					taskItem.configure({
						nested: true,
						a11y: {
							checkboxLabel: (node: ProseMirrorNode) => node.textContent || window.panel.t("tiptap.toolbar.button.taskList"),
						},
					})
				);
			}

			if (props.kirbytags === false) {
				builtIns.push(
					kirbytag.configure({
						endpoints: props.endpoints,
						kirbytagAttributes: props.kirbytagAttributes,
						items: props.kirbytagItems,
					})
				);
			}

			if (isMarkdown || stored.includes("kirbytagRaw") || stored.includes("rawSource")) {
				builtIns.push(kirbytagRaw, rawSource);
			}

			if (props.inline) {
				builtIns.push(inlineEnter);
			}

			const newEditor = new Editor({
				content: initialContent,
				editable: !props.disabled,
				injectNonce: document.querySelector<HTMLScriptElement>("script[nonce]")?.nonce,
				extensions: withRegistry(builtIns, registryExtensions, props.extensions),
				editorProps: {
					scrollThreshold: belowStickyToolbar,
					scrollMargin: belowStickyToolbar,
					handlePaste: eventHandlers.handlePaste,
					handleDrop: eventHandlers.handleDrop,
					handleDOMEvents: {
						dragstart: (view) => {
							window.addEventListener("drop", () => view.dom.dispatchEvent(new DragEvent("dragend")), { once: true });
						},
						drop: (view) => !view.editable,
					},
					transformPastedHTML: (html: string) =>
						transformLinksToKirbyTags(splitParagraphsAtBreakRuns(wordListsToHtml(html)), props.kirbytagAttributes),
				},
				onCreate: ({ editor: editorInstance }) => {
					editorInstance.view.dom.setAttribute(
						"spellcheck",
						String(props.spellcheck)
					);
					editorInstance.view.dom.setAttribute("aria-label", props.label);
					editorInstance.view.dom.setAttribute("aria-required", String(props.required));
					editorInstance.view.dom.setAttribute("aria-readonly", String(props.disabled));
					onEditorCreate(editorInstance as unknown as Editor);
				},
				onUpdate: ({ editor: editorInstance }) =>
					onContentUpdate(editorInstance as unknown as Editor),
			});

			if (!fitsSchema(newEditor.schema, initialContent)) {
				newEditor.destroy();
				throw new Error(`Field "${props.name}": the stored text uses a format that no button or extension provides`);
			}

			editor.value = newEditor as unknown as Editor;
		} catch (error) {
			editor.value = null;
			throw error;
		}
	};

	onUnmounted(() => {
		editor.value?.destroy();
	});

	return {
		editor,
		allowedButtons,
		createEditor,
	};
}
