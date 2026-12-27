import { findKirbyTagRanges } from "./kirbyTags";
import type { TiptapDocument } from "../types";

/**
 * Content processing utilities for Tiptap editor
 * Handles conversion of plain text to Tiptap JSON format
 */

const splitLinesOutsideTags = (text: string): string[] => {
	const ranges = findKirbyTagRanges(text);

	return text
		.replace(/\n/g, (lineBreak, index) => ranges.some(([start, end]) => index > start && index < end) ? lineBreak : "\r")
		.split("\r");
};

/**
 * Processes plain text with double line breaks into paragraph structures
 */
export function processPlainTextParagraphs(text: string): TiptapDocument | null {
	// Only process plain text strings that contain double line breaks
	if (typeof text !== "string") return null;

	const normalized = text.replace(/\r\n?/g, "\n");
	const breaksTag = findKirbyTagRanges(normalized).some(([start, end]) => normalized.slice(start, end).includes("\n"));
	if (!normalized.includes("\n\n") && !breaksTag) return null;

	const paragraphs = normalized
		.split(/\n{2,}/) // Split on 2+ newlines
		.map(text => text.trim())
		.filter(Boolean) // Remove empty strings
		.map(text => ({
			type: "paragraph" as const,
			content: splitLinesOutsideTags(text).flatMap((line, index) => [
				...(index ? [{ type: "hardBreak" as const }] : []),
				...(line ? [{ type: "text" as const, text: line }] : []),
			])
		}));

	return {
		type: "doc",
		content: paragraphs.length ? paragraphs : [{
			type: "paragraph",
			content: []
		}]
	};
}
