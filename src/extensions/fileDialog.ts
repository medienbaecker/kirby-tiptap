import { Extension } from "@tiptap/core";
import type { Editor } from "@tiptap/core";
import { NodeSelection } from "@tiptap/pm/state";
import {
	parseKirbyTag,
	generateKirbyTag,
	getFieldApiPath,
	getTagEditingContext,
	isFileTag,
	processKirbyTagApi,
	replaceTag,
	invalidField,
	tagName,
	unsavableValue,
} from "../utils/kirbyTags";
import type { TagEditingContext } from "../utils/kirbyTags";
import { dialogFields, openOnce, processFieldValues, tiptapValuesFromMarkdown, tiptapValuesToMarkdown } from "../utils/dialogFields";
import { buildUploadOptions } from "../utils/upload";
import type { EndpointsConfig, FilesConfig, KirbytagsMap, ParsedKirbyTag, DialogFieldConfig, UploadsConfig } from "../types";

interface FileDialogOptions {
	endpoints?: EndpointsConfig;
	format?: "json" | "markdown";
	files?: FilesConfig;
	kirbytagAttributes?: KirbytagsMap;
	uploads?: UploadsConfig | false;
}

interface PickedFile {
	id: string;
	uuid?: string;
	dragText: string;
}

declare module "@tiptap/core" {
	interface Commands<ReturnType> {
		fileDialog: {
			/**
			 * Opens the file dialog: edits the file tag at the selection, or inserts a new one
			 */
			openFileDialog: () => ReturnType;
			/**
			 * Uploads files (or opens the system file picker) and inserts their tags
			 */
			uploadFiles: (files?: FileList) => ReturnType;
		};
	}
}

const restoreSelectionAt = (editor: Editor) => {
	const { selection } = editor.state;
	return (callback?: () => void) => {
		setTimeout(() => {
			const chain = editor.chain();
			if (selection instanceof NodeSelection) {
				chain.setNodeSelection(selection.from);
			} else {
				chain.setTextSelection({ from: selection.from, to: selection.to });
			}
			chain.focus(undefined, { scrollIntoView: false }).run();
			callback?.();
		});
	};
};

const findFileByReference = async (
	reference: string,
	type: string,
	endpoints: EndpointsConfig
): Promise<string | null> => {
	try {
		const response = await window.panel.api.post<{ id?: string }>(
			`${getFieldApiPath(endpoints)}/resolve-kirbytag`,
			{ reference, type }
		);
		return response.id || null;
	} catch {
		return null;
	}
};

const buildTag = async (
	file: PickedFile | undefined,
	tag: string,
	fieldValues: Record<string, unknown> | undefined,
	originalReference: string | null,
	options: FileDialogOptions
): Promise<string> => {
	const { endpoints, kirbytagAttributes } = options;
	let content = file
		? await processKirbyTagApi(file.dragText, endpoints, window.panel)
		: generateKirbyTag(tag, originalReference ?? "");

	const values = Object.fromEntries(
		Object.entries(JSON.parse(JSON.stringify(fieldValues ?? {}))).filter(
			([, value]) => value !== null && value !== undefined && value !== ""
		)
	);

	if (!Object.keys(values).length && !originalReference && tag === tagName(content)) return content;

	try {
		const { _type, uuid, href, value, ...attributes } = parseKirbyTag(content, kirbytagAttributes);
		const reference = originalReference || uuid || href || value || "";
		content = generateKirbyTag(tag, reference, { ...attributes, ...values });
		return Object.keys(values).length
			? await processKirbyTagApi(content, endpoints, window.panel)
			: content;
	} catch {
		return content;
	}
};

const upload = async (editor: Editor, options: FileDialogOptions, files?: FileList, range?: { from: number; to: number }): Promise<void> => {
	const panel = window.panel;
	const { endpoints = { field: "" }, uploads } = options;

	if (!uploads) {
		panel.notification.error(panel.t("tiptap.upload.error.disabled"));
		return;
	}

	const restoreSelection = restoreSelectionAt(editor);

	const insert = (tags: string[]) => {
		if (!tags.length) {
			panel.notification.error(panel.t("tiptap.upload.error.noData"));
			return;
		}
		if (range) {
			replaceTag(editor, range, tags.join(" "));
		} else {
			editor.commands.insertContent({ type: "text", text: tags.join(" ") });
		}
	};

	const uploadOptions = buildUploadOptions(endpoints, uploads, panel, {
		cancel: () => restoreSelection(),
		error: (error) => {
			restoreSelection();
			const failed = panel.t("tiptap.upload.error.failed");
			panel.notification.error(error.message ? `${failed}: ${error.message}` : failed);
		},
		done: (tags) => restoreSelection(() => insert(tags)),
	});

	if (!files) {
		panel.upload.pick(uploadOptions);
		return;
	}

	// Files dropped onto the picker are already in hand: upload them
	// straight away, no OS picker and no confirm dialog. upload.done()
	// closes the still-open file dialog before insert runs.
	panel.upload.select(files, uploadOptions);
	await panel.upload.submit();

	const failed = panel.upload.files.find((file) => !file.completed);
	if (failed) {
		if (panel.upload.completed.length) await uploadOptions.on.complete(panel.upload.completed);
		panel.upload.reset();
		uploadOptions.on.error?.(new Error(failed.error ?? ""));
	}
};

const prepare = async (
	editor: Editor,
	options: FileDialogOptions,
	fields: Record<string, DialogFieldConfig>,
	endpoints: EndpointsConfig
): Promise<{
	context: TagEditingContext;
	initial: ParsedKirbyTag;
	value: string[];
	fieldValues: Record<string, unknown>;
}> => {
	const doc = editor.state.doc;
	const context = getTagEditingContext(editor, isFileTag);

	let initial: ParsedKirbyTag = { _type: "" };
	let value: string[] = [];

	if (context.isEditing && context.tagText) {
		initial = parseKirbyTag(context.tagText, options.kirbytagAttributes);
		const fileId = initial.uuid
			? await findFileByReference(initial.uuid, initial._type, endpoints)
			: null;
		value = fileId ? [fileId] : [];
	}

	const { _type, uuid, href, value: tagValue, ...attributes } = initial;
	const fieldValues = await tiptapValuesFromMarkdown(processFieldValues(attributes, fields), fields, endpoints);

	return editor.state.doc === doc
		? { context, initial, value, fieldValues }
		: prepare(editor, options, fields, endpoints);
};

const openDialog = async (editor: Editor, options: FileDialogOptions): Promise<void> => {
	const panel = window.panel;
	const { endpoints = { field: "" }, files, kirbytagAttributes } = options;
	const fields = dialogFields(files?.fields as Record<string, DialogFieldConfig>, endpoints);
	const { context, initial, value, fieldValues: initialValues } = await prepare(editor, options, fields, endpoints);
	const restoreSelection = restoreSelectionAt(editor);
	let submitting = false;
	let closed = false;

	await panel.dialog.open(`${endpoints.field}/files`, {
		query: {
			editing: context.isEditing,
			field: endpoints.field,
			tagType: initial._type,
			value,
			values: JSON.stringify(initialValues),
		},
		on: {
			closed: () => {
				closed = true;
			},
			cancel: () => {
				restoreSelection();
			},
			...(options.uploads ? { drop: (files: FileList) => upload(editor, options, files, context.replaceRange) } : {}),
			submit: async ({ file, tag, values }: { file?: PickedFile; tag: string; values: Record<string, unknown> }) => {
				if (!file && !context.isEditing) {
					panel.notification.error(panel.t("error.validation.required"));
					return;
				}

				if (submitting) return;
				submitting = true;

				try {
					const fieldValues = await tiptapValuesToMarkdown(values, fields, endpoints);
					if (typeof fieldValues === "string") {
						if (!closed) panel.notification.error(invalidField(fieldValues, fields));
						return;
					}

					const unsavable = unsavableValue(tag, fieldValues, fields, kirbytagAttributes, options.format);
					if (unsavable) {
						if (!closed) panel.notification.error(unsavable);
						return;
					}

					// Same file as before, or a URL or missing file: keep the original reference so
					// editing attributes doesn't rewrite filename → UUID
					const originalReference =
						context.isEditing && initial.uuid && (!file || value[0] === (file.uuid ?? file.id)) ? initial.uuid : null;
					const content = await buildTag(file, tag, fieldValues, originalReference, options);
					if (closed) return;

					panel.dialog.close();

					restoreSelection(() => {
						if (context.isEditing && context.replaceRange) {
							replaceTag(editor, context.replaceRange, content);
						} else {
							editor.commands.insertContent({ type: "text", text: content });
						}
					});
				} finally {
					submitting = false;
				}
			},
		},
	});
};

export const FileDialog = Extension.create<FileDialogOptions>({
	name: "fileDialog",

	addOptions() {
		return {
			endpoints: undefined,
			files: undefined,
			format: undefined,
			kirbytagAttributes: undefined,
			uploads: false,
		};
	},

	addCommands() {
		return {
			openFileDialog:
				() =>
				({ editor, dispatch }) => {
					if (dispatch) openOnce(editor, () => openDialog(editor, this.options));
					return true;
				},
			uploadFiles:
				(files) =>
				({ editor, dispatch }) => {
					if (dispatch) upload(editor, this.options, files);
					return true;
				},
		};
	},
});
