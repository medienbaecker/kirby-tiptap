<template>
	<NodeViewWrapper as="span" class="tiptap-kirbytag" :title="tag.title" data-drag-handle @mousedown="select" @click="edit">
		<Pill v-bind="tag.props" :href="tag.link" tabindex="-1" draggable="false">
			<template v-if="$slots.default" #default><slot /></template>
		</Pill>
	</NodeViewWrapper>
</template>

<script>
import { NodeViewWrapper, nodeViewProps } from '@tiptap/vue-3';
import { extendsSelection } from '../extensions/kirbytag';
import { pill } from '../utils/pill';
import Pill from './Pill.vue';

const keepDialogOnDoubleClick = () =>
	window.addEventListener('mousedown', (event) => event.detail > 1 && event.stopPropagation(), { capture: true, once: true });

export default {
	components: { NodeViewWrapper, Pill },

	props: nodeViewProps,

	computed: {
		tag() {
			const { endpoints, kirbytagAttributes } = this.extension.options;
			return pill(this.node.attrs.text, endpoints?.model ?? "", kirbytagAttributes);
		},
	},

	methods: {
		select(event) {
			if (extendsSelection(this.editor.view, event)) return;
			this.editor.commands.setNodeSelection(this.getPos());
			this.editor.view.focus();
		},

		edit(event) {
			if (event.metaKey || event.ctrlKey || event.shiftKey) return;
			event.preventDefault();
			if (!this.editor.isEditable) return;
			keepDialogOnDoubleClick();
			this.editor.chain().setNodeSelection(this.getPos()).editKirbytag().run();
		}
	}
};
</script>
