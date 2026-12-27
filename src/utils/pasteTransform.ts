import { buildLinkTag, isBareUrlAnchor } from "./inputValidation";
import type { KirbytagsMap } from "../types";

/**
 * Replaces <a> elements in HTML with KirbyTag text equivalents.
 * E.g. <a href="https://example.com">click here</a>
 *    → (link: https://example.com text: click here)
 */
export function transformLinksToKirbyTags(html: string, tags?: KirbytagsMap): string {
	const doc = new DOMParser().parseFromString(html, "text/html");

	for (const anchor of Array.from(doc.querySelectorAll("a[href]"))) {
		const href = anchor.getAttribute("href") || "";
		// Newlines inside a tag split it across text nodes and break detection
		const text = (anchor.textContent || "").replace(/\s+/g, " ").trim();

		if (
			!href ||
			!text ||
			/^#(_|$|sdfootnote|sdendnote)/.test(href) ||
			/^(javascript|data):/i.test(href) ||
			isBareUrlAnchor(href, text)
		) {
			continue;
		}

		anchor.replaceWith(doc.createTextNode(buildLinkTag(href, text, tags) ?? text));
	}

	return doc.body.innerHTML;
}

/**
 * Word writes lists as paragraphs with typed markers. Turns them into real lists.
 */
export function wordListsToHtml(html: string): string {
	if (!html.includes("mso-list")) return html;

	const doc = new DOMParser().parseFromString(html, "text/html");
	const open: { list: Element; level: number }[] = [];

	for (const paragraph of Array.from(doc.querySelectorAll("p[style*='mso-list']"))) {
		const level = Number(paragraph.getAttribute("style")!.match(/mso-list:[^;]*level(\d)/)?.[1]);
		const marker = paragraph.querySelector("[style*='mso-list:Ignore']");
		if (!level || !marker) continue;

		const label = marker.textContent!.trim();
		const type = /^\(?[\da-z]+[.)]/i.test(label) ? "ol" : "ul";
		marker.remove();

		if (paragraph.previousElementSibling !== open[0]?.list) open.length = 0;
		while (open.length > 1 && open[open.length - 1].level > level) open.pop();

		let current = open[open.length - 1];
		if (current?.level >= level) {
			if (current.list.localName === type) {
				current.level = level;
			} else {
				open.pop();
				current = open[open.length - 1];
			}
		}

		if (!current || current.level < level) {
			const list = doc.createElement(type);
			if (type === "ol" && parseInt(label) > 1) list.setAttribute("start", String(parseInt(label)));
			if (current) current.list.lastElementChild!.append(list);
			else paragraph.before(list);
			current = { list, level };
			open.push(current);
		}

		const item = doc.createElement("li");
		item.append(...paragraph.childNodes);
		current.list.append(item);
		paragraph.remove();
	}

	return doc.body.innerHTML;
}

const BLOCKS = "p, div, li, blockquote, h1, h2, h3, h4, h5, h6, td, th, body";
const SPLITS_INTO_SIBLINGS = "p, div, h1, h2, h3, h4, h5, h6";

const isBreak = (node: Node): boolean => node.nodeName === "BR";

const hasRule = (node: Node): boolean =>
	node.nodeName === "HR" ||
	((node instanceof Element || node instanceof DocumentFragment) && node.querySelector("hr") !== null);

const isBlank = (node: Node): boolean => !/\S/.test(node.textContent || "") && !hasRule(node);

const BLOCK_SIBLINGS = "p, div, ul, ol, blockquote, h1, h2, h3, h4, h5, h6, table, pre, hr";

const endsLine = (node: Node | null): boolean =>
	node === null || (node instanceof Element && node.matches(BLOCK_SIBLINGS));

const neighbour = (node: Node, side: "previousSibling" | "nextSibling"): Node | null => {
	let sibling = node[side];
	while (sibling?.nodeType === Node.TEXT_NODE && isBlank(sibling)) sibling = sibling[side];
	return sibling || node.parentElement!.matches(BLOCKS) ? sibling : neighbour(node.parentElement!, side);
};

const isBlankLine = (first: Node, last: Node): boolean =>
	endsLine(neighbour(first, "previousSibling")) && endsLine(neighbour(last, "nextSibling"));

function findBreakRun(doc: Document): [Element, Node] | null {
	for (const br of Array.from(doc.body.querySelectorAll("br"))) {
		if (br.closest("pre, code") || (br.previousSibling && isBreak(br.previousSibling))) {
			continue;
		}

		let last: Node = br;
		let breaks = 1;
		for (let node = neighbour(br, "nextSibling"); node && isBlank(node) && !endsLine(node); node = neighbour(node, "nextSibling")) {
			if (isBreak(node) || (node instanceof Element && node.querySelector("br"))) {
				last = node;
				breaks++;
			}
		}

		if (breaks > 1 || isBlankLine(br, last)) {
			return [br, last];
		}
	}

	return null;
}

export function splitParagraphsAtBreakRuns(html: string): string {
	if (html.includes("data-pm-slice")) {
		return html;
	}

	const doc = new DOMParser().parseFromString(html, "text/html");

	for (let run = findBreakRun(doc); run; run = findBreakRun(doc)) {
		const [first, last] = run;
		const block = first.closest(BLOCKS)!;

		const before = doc.createRange();
		before.setStart(block, 0);
		before.setEndBefore(first);
		const head = before.extractContents();

		const after = doc.createRange();
		after.setStartAfter(last);
		after.setEnd(block, block.childNodes.length);
		const tail = after.extractContents();

		const parts = [head, tail].filter((part) => !isBlank(part));

		if (block.matches(SPLITS_INTO_SIBLINGS)) {
			block.replaceWith(
				...parts.map((part) => {
					const sibling = block.cloneNode(false) as Element;
					sibling.append(part);
					return sibling;
				})
			);
			continue;
		}

		block.replaceChildren(
			...parts.map((part) => {
				const wrapper = doc.createElement("div");
				wrapper.append(part);
				return wrapper;
			})
		);
	}

	return doc.body.innerHTML;
}

export const containsAnchor = (value: string): boolean => /<a[\s>]/i.test(value);
