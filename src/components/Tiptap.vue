<template>
	<k-field class="k-tiptap-field" data-theme="field" :name="name" type="tiptap" v-bind="$props"
		:counter="counterOptions">
		<div :data-disabled="disabled" :data-size="size" :data-inline="inline" class="k-input k-tiptap-input">
			<TiptapInput ref="input" v-bind="$props" @input="handleInput" @editor="setEditor" />
		</div>
	</k-field>
</template>

<script>
import { markRaw } from 'vue'
import TiptapInput from './TiptapInput.vue'
import { props } from './props.js'
import { getVisibleDocText } from '../utils/kirbyTags'
import counter from "@/mixins/forms/counter.js";

export default {
	mixins: [counter],
	components: { TiptapInput },
	data() {
		return {
			editor: null,
			text: ''
		}
	},

	computed: {
		counterValue() {
			return this.text;
		}
	},

	watch: {
		value: { handler: "readText", flush: "post" }
	},

	mounted() {
		this.$el.querySelector('label')?.addEventListener('click', this.focus);
	},
	beforeUnmount() {
		this.$el.querySelector('label')?.removeEventListener('click', this.focus);
		this.editor?.off('update', this.readText);
	},
	methods: {
		// Without markRaw, Vue observes the editor's parser internals and any
		// computed that parses re-runs forever
		setEditor(editor) {
			this.editor = markRaw(editor);
			this.readText();
			editor.on('update', this.readText);
		},
		readText() {
			this.text = this.editor ? getVisibleDocText(this.editor.state.doc, this.kirbytagAttributes) : '';
		},
		focus() {
			this.$refs.input.focus();
		},
		handleInput(value) {
			this.$emit('input', value.json);
		}
	},
	props,
	emits: ['input']
}
</script>
