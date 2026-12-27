<template>
	<div class="k-tiptap-input-wrapper">
		<toolbar v-if="editor && !disabled && allowedButtons.length" :key="editor.instanceId" v-bind="$props" :editor="editor"
			:buttons="allowedButtons" />
		<editor-content :editor="editor" :class="['k-tiptap-editor-container', { 'input-focus': !disabled }]" :tabindex="disabled ? undefined : -1" :data-empty="isEmpty"
			:data-placeholder="placeholder" @focus="focus" />
	</div>
</template>

<script>
import { EditorContent } from '@tiptap/vue-3'
import { onMounted, getCurrentInstance, watch, ref } from 'vue'
import Toolbar from './Toolbar.vue'
import { props } from './props.js'
import { fitsSchema, useEditor } from '../composables/useEditor'
import { useContent } from '../composables/useContent'
import { createPasteHandler, createDropHandler } from '../utils/eventHandlers'

export default {
	components: { EditorContent, Toolbar },
	props,
	emits: ['editor', 'input'],

	setup(props, { emit }) {
		const instance = getCurrentInstance()
		const lastEmittedJson = ref(null)
		const isEmpty = ref(true)
		let loadedValue = props.value

		const { parseContent, emitContent, isEditorContent } = useContent(
			props,
			emit,
			lastEmittedJson,
			() => props.endpoints?.field === `${props.endpoints?.model}/fields/${props.name}`
				? instance.proxy.$panel.content.version('latest')[props.name]
				: loadedValue
		)

		const { editor, allowedButtons, createEditor } = useEditor(
			props,
			(editor) => {
				isEmpty.value = editor.isEmpty
				emitContent(editor)
			},
			(editor) => {
				isEmpty.value = editor.isEmpty
				emit('editor', editor)
			}
		)

		// The server's re-parse never matches lastEmittedJson, so every save
		// would otherwise reset the cursor
		const isCurrentContent = (value) => {
			try {
				const doc = typeof value === 'string' ? JSON.parse(value) : value
				if (doc?.type !== 'doc' || !editor.value) return false
				return isEditorContent(editor.value, doc)
			} catch {
				return false
			}
		}

		// Watch for external value changes
		watch(() => props.value, (newValue, oldValue) => {
			if (newValue === oldValue || newValue === lastEmittedJson.value) return
			loadedValue = newValue
			if (props.format === 'markdown' && isCurrentContent(newValue)) return

			lastEmittedJson.value = null
			const newContent = parseContent(newValue)
			if (!editor.value || !fitsSchema(editor.value.schema, newContent)) {
				editor.value?.destroy()
				createEditor(newContent, eventHandlers)
				return
			}

			const { doc, selection } = editor.value.state
			editor.value.commands.setContent(newContent, { emitUpdate: false })
			const next = editor.value.state.doc
			const change = doc.content.findDiffStart(next.content)
			const moved = change !== null && change < selection.from ? next.content.size - doc.content.size : 0
			editor.value.commands.setTextSelection(selection.from + moved)
			isEmpty.value = editor.value.isEmpty
		})

		watch(() => props.disabled, (disabled) => {
			editor.value?.setEditable(!disabled, false)
			editor.value?.view.dom.setAttribute('aria-readonly', String(disabled))
		})

		const eventHandlers = {
			handlePaste: createPasteHandler(editor, props.links?.options || ['email', 'url'], instance.proxy.$panel, props.endpoints, props.uploads, props.kirbytagAttributes),
			handleDrop: createDropHandler(editor, instance.proxy.$panel, instance.proxy.$helper, props.endpoints, props.uploads)
		}

		onMounted(() => {
			const content = parseContent(props.value)
			createEditor(content, eventHandlers)
			if (props.autofocus) focus()
		})

		const focus = () => {
			editor.value?.commands.focus()
		}

		return {
			editor,
			isEmpty,
			allowedButtons,
			focus
		}
	},
};
</script>

<style>
/* Making sure the input fills the whole width  */
.k-tiptap-input-wrapper {
	width: 100%;
}

/* Grid container for editor and placeholder */
.k-tiptap-editor-container {
	position: relative;
	display: grid;
	grid-template-areas: "content";
}

/* Base styles for the editor */
.tiptap {
	grid-area: content;
	/* min-width: auto would let a wide source block stretch the field */
	min-width: 0;
	padding: var(--input-padding-multiline);
	outline: none;
	width: 100%;
	min-height: var(--tiptap-size);
	line-height: var(--leading-normal);
	--tiptap-selection: color-mix(in srgb, var(--color-focus) 30%, transparent);
}

/* Sizes to be configured with the size option */
.k-tiptap-input[data-size="small"] {
	--tiptap-size: 7.5rem;
}

.k-tiptap-input[data-size="medium"] {
	--tiptap-size: 15rem;
}

.k-tiptap-input[data-size="large"] {
	--tiptap-size: 30rem;
}

.k-tiptap-input[data-size="huge"] {
	--tiptap-size: 45rem;
}

/* Placeholder */
.k-tiptap-editor-container[data-placeholder][data-empty="true"]::before {
	grid-area: content;
	content: attr(data-placeholder);
	color: var(--input-color-placeholder);
	pointer-events: none;
	white-space: pre-wrap;
	word-wrap: break-word;
	line-height: var(--leading-normal);
	padding: var(--input-padding-multiline);
}

/* Poor man's margin-trim  */
.k-tiptap-input:not([data-inline="true"]) .tiptap>* {
	&:not(:first-child) {
		margin-block-start: calc(1em * var(--leading-normal));
	}

	&:not(:last-child) {
		margin-block-end: calc(var(--text-sm) * var(--leading-normal));
	}
}

/* Headings */
.tiptap h1 {
	font-size: var(--text-h1);
	font-weight: var(--font-h1);
	line-height: var(--leading-h1);
}

.tiptap h2 {
	font-size: var(--text-h2);
	font-weight: var(--font-h2);
	line-height: var(--leading-h2);
}

.tiptap h3 {
	font-size: var(--text-h3);
	font-weight: var(--font-h3);
	line-height: var(--leading-h3);
}

.tiptap h4 {
	font-size: var(--text-h4);
	font-weight: var(--font-h4);
	line-height: var(--leading-h4);
}

.tiptap h5 {
	font-size: var(--text-h5);
	font-weight: var(--font-h5);
	line-height: var(--leading-h5);
}

.tiptap h6 {
	font-size: var(--text-h6);
	font-weight: var(--font-h6);
	line-height: var(--leading-h6);
}

/* Lists */
.tiptap :where(ul, ol) {
	padding-inline-start: 3ch;
}

.tiptap ul {
	list-style-type: disc;
}

.tiptap ul ul {
	list-style-type: circle;
}

.tiptap ul ul ul {
	list-style-type: square;
}

.tiptap ol {
	list-style-type: decimal;
}

/* Task Lists */
.tiptap ul[data-type="taskList"] {
	list-style: none;
	padding-inline-start: 0;
	display: flex;
	flex-direction: column;
	gap: 0.25rem;
}

.tiptap ul[data-type="taskList"] ul[data-type="taskList"] {
	margin-block-start: .25rem;
}

.tiptap ul[data-type="taskList"] > li {
	display: flex;
	align-items: baseline;
	gap: .5rem;
}

/* Checkbox, aligned with first line */
.tiptap ul[data-type="taskList"] input {
	display: block;
	position: relative;
	top: .2em;
}

/* Label */
.tiptap ul[data-type="taskList"] li>div {
	width: 100%;
}

/* Code */
.tiptap code {
	padding: var(--spacing-1);
	font-size: var(--code-inline-font-size);
	font-family: var(--code-font-family);
	background: var(--color-blue-300);
	color: var(--color-blue-900);
	border-radius: var(--rounded);

	[data-theme="dark"] & {
		background: var(--color-blue-800);
		color: inherit;
	}
}

.tiptap pre code {
	display: block;
}

/* Blockquote */
.tiptap blockquote {
	padding-inline-start: var(--spacing-2);
	border-inline-start: 2px solid currentColor;
}

/* Horizontal rule */
.tiptap hr {
	cursor: pointer;
	height: 1px;
	background-color: currentColor;
	color: var(--color-border);
	margin: 1rem 0;
	position: relative;
	overflow: visible;

	/* Making it a bit easier to click */
	&:after {
		content: '';
		display: block;
		position: absolute;
		top: -.25rem;
		bottom: -.25rem;
		left: -.25rem;
		right: -.25rem;
		opacity: .25;
		border-radius: 20rem;
	}

	&.ProseMirror-selectednode {
		color: var(--color-blue-600);

		&:after {
			background-color: var(--color-blue-400);
		}
	}
}

/* Kirbytags */
.tiptap .kirbytag {
	border-radius: var(--rounded);
	color: var(--color-yellow-900);
	background: var(--color-yellow-200);

	[data-theme=dark] & {
		background: var(--color-yellow-800);
		color: inherit;
	}
}

.tiptap .html-raw,
.tiptap pre[data-raw-source] {
	font-family: var(--code-font-family);
	font-size: var(--code-inline-font-size);
	color: var(--color-text-dimmed);

	&.ProseMirror-selectednode {
		background-color: var(--tiptap-selection);
	}
}

.tiptap .kirbytag+.kirbytag {
	border-start-start-radius: 0;
	border-end-start-radius: 0;
}

.tiptap .kirbytag:has(+ .kirbytag) {
	border-start-end-radius: 0;
	border-end-end-radius: 0;
}

.tiptap .kirbytag-ref {
	text-decoration: underline;
	text-decoration-color: color-mix(in srgb, currentColor, transparent 60%);
	text-underline-offset: .15em;
	text-decoration-thickness: .075em;
	word-break: break-word;
}

.tiptap.cmd-held .kirbytag-ref {
	cursor: pointer;

	&:hover {
		text-decoration-color: currentColor;
	}
}

/* Visual KirbyTags */
.tiptap-kirbytag {
	cursor: pointer;
}

.tiptap ::selection {
	background: var(--tiptap-selection);
}

.tiptap[contenteditable="true"]:not(.ProseMirror-focused) ::selection {
	background: transparent;
}

.k-tiptap-input[data-disabled="true"] .k-tiptap-pill:not([data-theme]) {
	--pill-color-back: light-dark(var(--color-gray-300), var(--color-gray-800));
}

.tiptap .k-tiptap-pill::selection,
.tiptap .k-tiptap-pill *::selection {
	background: transparent;
}

.tiptap .tiptap-selection:not(.tiptap-kirbytag) {
	background: var(--tiptap-selection);
}

.tiptap-kirbytag-in-selection .k-tiptap-pill {
	--pill-color-back: var(--tiptap-selection);
	outline: 2px solid transparent;
}

.tiptap-kirbytag-in-selection .k-tiptap-pill-start::after {
	content: '';
	position: absolute;
	inset-block: -2px;
	inset-inline-start: 0;
	inline-size: 1lh;
	background: var(--tiptap-selection);
	border-start-start-radius: var(--rounded-sm);
	border-end-start-radius: var(--rounded-sm);
}

/* Override Kirby's pointer-events: none on block contents when Cmd/Ctrl is held (multiselect) */
.k-blocks-list[data-multi-select-key="true"] .kirbytag-ref {
	pointer-events: all;
}

.tiptap[data-pill-caret] {
	caret-color: transparent;
}

.tiptap-pill-caret {
	display: none;
	position: absolute;
	border-inline-start: 1px solid currentColor;
	pointer-events: none;
	animation: tiptap-pill-caret-blink 1s step-end infinite;
}

.ProseMirror-focused + .tiptap-pill-caret:not([hidden]) {
	display: block;
}

@keyframes tiptap-pill-caret-blink {
	50% {
		visibility: hidden;
	}
}

.tiptap img.ProseMirror-separator:first-child {
	position: absolute;
}

/* Gap cursor */
.tiptap .ProseMirror-gapcursor:after {
	border-top-color: currentColor;
}

/* Invisible characters */
.tiptap-invisible-character {
	display: inline-block;
	position: relative;
	opacity: .33;
}

.tiptap-invisible-character--soft-hyphen {
	width: 1px;
	height: 1lh;
	background-color: currentColor;
	vertical-align: top;
}

.tiptap-invisible-character--non-breaking-space {
	vertical-align: baseline;
}

.tiptap-invisible-character--non-breaking-space::before {
	content: ' ';
	position: absolute;
	height: 1px;
	background-color: currentColor;
}
</style>