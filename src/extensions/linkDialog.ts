import { Extension } from "@tiptap/core";
import type { Editor } from "@tiptap/core";
import { parseKirbyTag, isLinkTag, getTagEditingContext, normalizeHref, processKirbyTagApi, replaceTag, unsavableValue } from "../utils/kirbyTags";
import type { TagEditingContext } from "../utils/kirbyTags";
import { validateInput, generateLinkTag, splitHref } from "../utils/inputValidation";
import { processFieldValues } from "../utils/dialogFields";
import type { DialogFieldConfig, EndpointsConfig, KirbytagsMap, LinksConfig } from "../types";

interface LinkDialogOptions {
	endpoints?: EndpointsConfig;
	format?: "json" | "markdown";
	links?: LinksConfig;
	kirbytagAttributes?: KirbytagsMap;
}

declare module "@tiptap/core" {
	interface Commands<ReturnType> {
		linkDialog: {
			/**
			 * Opens the link dialog: edits the link tag at the selection, or inserts a new one
			 */
			openLinkDialog: () => ReturnType;
		};
	}
}

const buildFields = (links: LinksConfig = {}): Record<string, DialogFieldConfig> => {
	const panel = window.panel;
	const href: DialogFieldConfig = {
		label: panel.t("link"),
		required: true,
		type: "link",
	};

	if (links.options?.length) {
		href.options = links.options;
	}

	return {
		href,
		text: { label: panel.t("link.text"), type: "text" },
		...(links.fields as Record<string, DialogFieldConfig>),
	};
};

const initialValues = (
	context: TagEditingContext,
	options: LinkDialogOptions
): Record<string, unknown> => {
	if (context.isEditing && context.tagText) {
		const parsed = parseKirbyTag(context.tagText, options.kirbytagAttributes);

		// Normalize href based on tag type
		if (parsed._type === "email") parsed.href = "mailto:" + parsed.href;
		if (parsed._type === "tel") parsed.href = "tel:" + parsed.href;

		return parsed;
	}

	const selectedText = context.selectedText || "";
	const input = validateInput(selectedText, options.links?.options || []);
	return input.type === "unknown" ? { href: "", text: selectedText } : { href: input.href, text: "" };
};

const openDialog = (editor: Editor, options: LinkDialogOptions): void => {
	const panel = window.panel;
	const context = getTagEditingContext(editor, isLinkTag);
	const fields = buildFields(options.links);
	let submitting = false;
	let closed = false;

	panel.dialog.open({
		component: "tiptap-link-dialog",
		props: {
			fields,
			value: processFieldValues(initialValues(context, options), fields),
			submitButton: panel.t(context.isEditing ? "change" : "insert"),
			removable: context.isEditing,
			tags: options.kirbytagAttributes,
		},
		on: {
			closed: () => {
				closed = true;
			},
			cancel: () => {
				panel.dialog.close();
				editor.chain().focus().run();
			},
			remove: () => {
				panel.dialog.close();

				if (!context.replaceRange || !context.tagText) {
					editor.chain().focus().run();
					return;
				}

				const { text } = parseKirbyTag(context.tagText, options.kirbytagAttributes);
				editor.chain().focus().deleteRange(context.replaceRange).insertContent(text ? { type: "text", text } : "").run();
			},
			submit: async (values: { href: string; [key: string]: string }) => {
				if (!values.href) {
					panel.notification.error(panel.t("error.validation.required"));
					return;
				}

				const { type, mainValue } = splitHref(values.href);
				const unsavable = unsavableValue(
					type,
					{ ...values, href: mainValue },
					fields,
					options.kirbytagAttributes,
					options.format
				);
				if (unsavable) {
					panel.notification.error(unsavable);
					return;
				}

				if (submitting) return;
				submitting = true;

				// Convert permalinks to page:// or file:// format
				values.href = normalizeHref(values.href);

				const kirbyTag = await processKirbyTagApi(generateLinkTag(values), options.endpoints, panel);
				if (closed) return;

				panel.dialog.close();
				if (context.isEditing && context.replaceRange) {
					replaceTag(editor, context.replaceRange, kirbyTag);
				} else {
					editor.chain().focus().insertContent({ type: "text", text: kirbyTag }).run();
				}
			},
		},
	});
};

export const LinkDialog = Extension.create<LinkDialogOptions>({
	name: "linkDialog",

	addOptions() {
		return {
			endpoints: undefined,
			format: undefined,
			links: undefined,
			kirbytagAttributes: undefined,
		};
	},

	addCommands() {
		return {
			openLinkDialog:
				() =>
				({ editor, dispatch }) => {
					if (dispatch) openDialog(editor, this.options);
					return true;
				},
		};
	},
});
