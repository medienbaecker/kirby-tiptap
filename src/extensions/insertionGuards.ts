import { Extension } from "@tiptap/core";
import type { Editor } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { AddMarkStep, ReplaceAroundStep } from "@tiptap/pm/transform";
import type { EditorState, Transaction } from "@tiptap/pm/state";
import { isHistoryTransaction } from "@tiptap/pm/history";
import type {
	Node as ProseMirrorNode,
	ResolvedPos,
} from "@tiptap/pm/model";
import { findKirbyTagRanges, tagName } from "../utils/kirbyTags";
import type { KirbytagsMap } from "../types";
import { HTML_RAW } from "./rawSource";

const FORMATTING_MARKS = new Set(["bold", "italic", "strike"]);
const GUARDED_MARKS = new Set([...FORMATTING_MARKS, "code"]);

interface InsertionGuardsOptions {
	format?: "json" | "markdown";
	kirbytagAttributes?: KirbytagsMap;
}

// Plugin state is the only carrier the guards can read from a bare EditorState
const guardsKey = new PluginKey<boolean>("insertionGuards");

const isMarkdownField = (state: EditorState): boolean =>
	guardsKey.getState(state) === true;

function touchesRawHtml($from: ResolvedPos, $to: ResolvedPos = $from): boolean {
	if ($from.parent !== $to.parent) return false;

	const from = posToCharIndex($from.parent, $from.parentOffset);
	const to = posToCharIndex($to.parent, $to.parentOffset);

	for (const match of textOf($from.parent).matchAll(HTML_RAW)) {
		const start = match.index as number;
		const end = start + match[0].length;
		if (from < end && to > start) return true;
	}

	return false;
}

const textOf = (block: ProseMirrorNode): string =>
	block.textBetween(0, block.content.size, undefined, () => "");

function charIndexToPos(
	block: ProseMirrorNode,
	contentStart: number,
	charIndex: number
): number {
	let pos = contentStart;
	let chars = 0;
	let found = false;

	block.forEach((child) => {
		if (found) return;
		if (child.isText) {
			const len = child.text?.length ?? 0;
			if (charIndex < chars + len) {
				pos += charIndex - chars;
				found = true;
				return;
			}
			chars += len;
		}
		pos += child.nodeSize;
	});

	return pos;
}

function posToCharIndex(block: ProseMirrorNode, parentOffset: number): number {
	let chars = 0;

	block.forEach((child, offset) => {
		if (!child.isText || offset >= parentOffset) return;
		chars += Math.min(child.nodeSize, parentOffset - offset);
	});

	return chars;
}

const knownTagRanges = (text: string, tags?: KirbytagsMap): [number, number][] =>
	findKirbyTagRanges(text).filter(
		([start, end]) => !tags || Object.prototype.hasOwnProperty.call(tags, tagName(text.slice(start, end)))
	);

function breaksInTagsToText(state: EditorState, tags?: KirbytagsMap): Transaction | null {
	const transaction = state.tr;

	state.doc.descendants((node, pos) => {
		if (node.type.spec.code) return false;
		if (!node.isTextblock) return;

		let text = "";
		node.forEach((child) => {
			text += child.type.name === "hardBreak" ? "\n" : child.text ?? "\ufffc".repeat(child.nodeSize);
		});
		const ranges = knownTagRanges(text, tags);
		node.forEach((child, offset) => {
			if (child.type.name !== "hardBreak" || !ranges.some(([start, end]) => offset > start && offset < end)) return;
			transaction.insertText("\n", pos + 1 + offset, pos + 2 + offset);
		});
	});

	return transaction.docChanged ? transaction : null;
}

function lineBreaks(doc: ProseMirrorNode, tags?: KirbytagsMap): number[] {
	const positions: number[] = [];

	doc.descendants((node, pos) => {
		if (node.type.spec.code) return false;
		if (!node.isTextblock) return;

		const ranges = knownTagRanges(textOf(node), tags);
		node.forEach((child, offset) => {
			if (!child.text?.includes("\n") || child.marks.some((mark) => mark.type.name === "kirbytagRaw")) return;
			for (const { index } of child.text.matchAll(/\n/g)) {
				const char = posToCharIndex(node, offset + index);
				if (!ranges.some(([start, end]) => char > start && char < end)) positions.push(pos + 1 + offset + index);
			}
		});
	});

	return positions;
}

function newLineBreaksToNodes(transactions: readonly Transaction[], oldState: EditorState, state: EditorState, tags?: KirbytagsMap): Transaction | null {
	if (transactions.some((transaction) => transaction.getMeta("preventUpdate") || isHistoryTransaction(transaction))) return null;

	const stored = new Set(
		lineBreaks(oldState.doc, tags).map((position) => transactions.reduce((pos, { mapping }) => mapping.map(pos), position))
	);
	const positions = lineBreaks(state.doc, tags).filter((position) => !stored.has(position));
	if (!positions.length) return null;

	const transaction = state.tr;
	for (const position of positions.reverse()) {
		transaction.replaceWith(position, position + 1, state.schema.nodes.hardBreak.create());
	}
	return transaction;
}

/**
 * Checks whether a KirbyTag can be inserted at the given position.
 */
export function canInsertKirbyTag(state: EditorState, pos?: number): boolean {
	const $pos = pos != null ? state.doc.resolve(pos) : state.selection.$from;

	// No KirbyTags in code contexts
	if ($pos.parent.type.spec.code) return false;

	if (isMarkdownField(state) && touchesRawHtml($pos)) return false;

	// No nested KirbyTags
	const parent = $pos.parent;
	const offset = $pos.parentOffset;
	return !findKirbyTagRanges(textOf(parent)).some(
		([start, end]) => offset > charIndexToPos(parent, 0, start) && offset < charIndexToPos(parent, 0, end)
	);
}

/**
 * disabledCheck for tag-insertion buttons (link, file): disabled in code
 * contexts and inside existing KirbyTags (no nested tags).
 */
export const kirbyTagDisabledCheck = (editor: Editor): boolean =>
	!canInsertKirbyTag(editor.state);

/**
 * disabledCheck for text-formatting buttons (bold/italic/strike): disabled where
 * inline formatting doesn't belong. Not inside a KirbyTag, though — its text can
 * be formatted.
 */
export const formattingDisabledCheck = (editor: Editor): boolean =>
	editor.state.selection.$from.parent.type.spec.code === true || editor.isActive("code");

export const rawHtmlDisabledCheck = (editor: Editor): boolean =>
	isMarkdownField(editor.state) &&
	touchesRawHtml(editor.state.selection.$from, editor.state.selection.$to);

export const InsertionGuards = Extension.create<InsertionGuardsOptions>({
	name: "insertionGuards",

	addOptions() {
		return { format: undefined };
	},

	addProseMirrorPlugins() {
		const markdown = this.options.format === "markdown";
		const { kirbytagAttributes } = this.options;

		return [
			new Plugin({
				key: guardsKey,
				state: {
					init: () => markdown,
					apply: (_tr, value) => value,
				},
				// A shortcut, an input rule or a paste never asks the toolbar.
				// Only additions are blocked, so a mark can still be toggled off
				filterTransaction(tr, state) {
					if (!markdown) return true;

					return tr.steps.every((step) => {
						if (step instanceof AddMarkStep) {
							if (GUARDED_MARKS.has(step.mark.type.name) === false) return true;

							return touchesRawHtml(
								state.doc.resolve(step.from),
								state.doc.resolve(step.to)
							) === false;
						}

						if (step instanceof ReplaceAroundStep) {
							const size = state.doc.content.size;
							let touched = false;

							state.doc.nodesBetween(Math.min(step.from, size), Math.min(step.to, size), (node) => {
								touched ||= node.isTextblock && node.textContent.search(HTML_RAW) !== -1;
							});

							return !touched;
						}

						return true;
					});
				},
				appendTransaction(transactions, oldState, newState) {
					if (!transactions.some((tr) => tr.docChanged)) return null;

					const breaks = breaksInTagsToText(newState, kirbytagAttributes) ?? newLineBreaksToNodes(transactions, oldState, newState, kirbytagAttributes);
					if (breaks) return breaks;

					// A KirbyTag's source must carry uniform marks, or it splits into
					// several text nodes and stops being detected. Strip disallowed
					// marks; for a partial formatting mark, normalize the whole tag.
					const tr = newState.tr;
					let modified = false;
					const { from: selFrom, to: selTo } = newState.selection;

					newState.doc.descendants((node, pos) => {
						if (!node.isTextblock) return;

						const ranges = findKirbyTagRanges(textOf(node));

						for (const [start, end] of ranges) {
							const from = charIndexToPos(node, pos + 1, start);
							const to = charIndexToPos(node, pos + 1, end);

							// Per mark type: how many of the tag's text nodes carry it.
							let textNodes = 0;
							const coverage = new Map<string, number>();
							newState.doc.nodesBetween(from, to, (child) => {
								if (!child.isText) return;
								textNodes++;
								for (const mark of child.marks) {
									const name = mark.type.name;
									coverage.set(name, (coverage.get(name) ?? 0) + 1);
								}
							});

							for (const [name, covered] of coverage) {
								const markType = newState.schema.marks[name];
								if (!markType) continue;

								// A tag inside kept source, such as a Markdown link's URL.
								if (name === "kirbytagRaw" && covered === textNodes) continue;

								// Non-formatting marks are never allowed on a tag.
								if (!FORMATTING_MARKS.has(name)) {
									tr.removeMark(from, to, markType);
									modified = true;
									continue;
								}

								// Already uniform across the whole tag — nothing to do.
								if (covered === textNodes) continue;

								// Partial: after a toggle the overlapping selection is fully
								// marked when adding and unmarked when removing, so its mark
								// state tells us which way to normalize the whole tag.
								const overlapFrom = Math.max(selFrom, from);
								const overlapTo = Math.min(selTo, to);
								const wantsMark =
									overlapFrom < overlapTo &&
									newState.doc.rangeHasMark(overlapFrom, overlapTo, markType);

								if (wantsMark) {
									tr.addMark(from, to, markType.create());
								} else {
									tr.removeMark(from, to, markType);
								}
								modified = true;
							}
						}
					});

					return modified ? tr : null;
				},
			}),
		];
	},
});
