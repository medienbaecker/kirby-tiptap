/**
 * Example: Code block with language selection
 *
 * Extends the built-in codeBlock: a language menu on its button, the
 * language above the code, and Tab for a tab character.
 *
 * Frontend snippet renders <code class="language-xxx"> for Prism / Highlight.js.
 */
(function () {
	window.kirbyTiptap ??= {};
	window.kirbyTiptap.registry ??= { extensions: [], buttons: [], shortcuts: [] };

	const LANGUAGES = [
		{ value: null, label: "Plain" },
		{ value: "javascript", label: "JavaScript" },
		{ value: "php", label: "PHP" },
		{ value: "css", label: "CSS" },
		{ value: "html", label: "HTML" },
		{ value: "bash", label: "Bash" },
		{ value: "json", label: "JSON" },
		{ value: "yaml", label: "YAML" },
	];

	window.kirbyTiptap.registry.extensions.push({
		name: "codeBlock",

		create({ tiptap, extensions }) {
			const { mergeAttributes } = tiptap.core;

			return extensions.codeBlock.extend({
				renderHTML({ node, HTMLAttributes }) {
					const lang = node.attrs.language;
					return [
						"pre",
						mergeAttributes(HTMLAttributes),
						["code", lang ? { class: "language-" + lang, "data-language": lang } : {}, 0],
					];
				},

				addKeyboardShortcuts() {
					return {
						...this.parent?.(),
						Tab: () => {
							if (!this.editor.isActive("codeBlock") || !this.editor.state.selection.empty) return false;
							this.editor.commands.insertContent("\t");
							return true;
						},
					};
				},
			});
		},

		buttons: () => [
			{
				name: "codeBlock",
				label: "Code block",
				icon: "code-block",
				shortcut: "Mod-Alt-c",
				command: ({ editor }) => editor.chain().focus().toggleCodeBlock().run(),
				activeCheck: ({ editor }) => editor.isActive("codeBlock"),
				dropdown: ({ editor }) => {
					const items = LANGUAGES.map((lang) => ({
						label: lang.label,
						click: () => {
							if (editor.isActive("codeBlock")) {
								editor.chain().focus().updateAttributes("codeBlock", { language: lang.value }).run();
							} else {
								editor.chain().focus().setCodeBlock({ language: lang.value }).run();
							}
						},
					}));

					if (editor.isActive("codeBlock")) {
						items.unshift({
							label: "—",
							click: () => editor.chain().focus().toggleCodeBlock().run(),
						});
					}

					return items;
				},
			},
		],
	});
})();
