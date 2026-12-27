import { CodeBlock as BaseCodeBlock } from "@tiptap/extension-code-block";
import { Plugin, PluginKey } from "@tiptap/pm/state";

/**
 * Keeps KirbyTags and line breaks as text when a paragraph becomes a code block
 */
export const CodeBlock = BaseCodeBlock.extend({
	content: "inline*",

	addProseMirrorPlugins() {
		return [
			...(this.parent?.() ?? []),
			new Plugin({
				key: new PluginKey("codeBlock"),
				appendTransaction: (transactions, _, state) => {
					if (!transactions.some((transaction) => transaction.docChanged)) return null;

					const transaction = state.tr;
					state.doc.descendants((node, position, parent) => {
						if (parent?.type.name !== this.name || node.isText) return;
						const text = node.type.name === "hardBreak" ? "\n" : node.attrs.text ?? "";
						const from = transaction.mapping.map(position);
						transaction.replaceWith(from, from + node.nodeSize, text ? state.schema.text(text) : []);
					});
					return transaction.docChanged ? transaction : null;
				},
			}),
		];
	},
});
