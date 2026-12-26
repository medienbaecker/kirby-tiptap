<template>
	<div :class="['k-tiptap-field-preview', $options.class, $attrs.class]" :style="$attrs.style">
		{{ column.before }}
		<k-text :text="text" />
		{{ column.after }}
	</div>
</template>

<script>
import { getHTMLFromFragment, getSchema } from '@tiptap/core';
import { Fragment, Node } from '@tiptap/pm/model';
import FieldPreview from "@/mixins/forms/fieldPreview.js";
import { h, render, watchEffect } from 'vue';
import { findKirbyTagRanges, isPillTag } from '../utils/kirbyTags';
import { pill } from '../utils/pill';
import Pill from './Pill.vue';
import { compileRegistry, withRegistry } from '../utils/registry';
import { coreButtons, coreExtensions } from '../utils/coreExtensions';
import { tiptapContext } from '../utils/tiptapExports';

const decorateKirbyTags = (html, visual, tags) => {
	const markup = [...html.matchAll(/<[^">]*(?:"[^"]*"[^">]*)*>/g)].map(({ 0: { length }, index }) => [index, index + length]);
	const ranges = findKirbyTagRanges(html).filter(([start]) => !markup.some(([from, to]) => start > from && start < to));
	if (ranges.length === 0) return html;
	let out = '';
	let cursor = 0;
	for (const [start, end] of ranges) {
		const tag = html.substring(start, end);
		out += html.substring(cursor, start);
		out += visual && isPillTag(tag, tags) && !tag.includes('<')
			? `<span class="tiptap-kirbytag" data-kirbytag="${tag.replaceAll('"', '&quot;')}"></span>`
			: `<span class="kirbytag">${tag}</span>`;
		cursor = end;
	}
	return out + html.substring(cursor);
};

// The registry doesn't change at runtime: one schema and tag list per field
// instead of per table cell.
const previews = new Map();
const preview = (field) => {
	const key = JSON.stringify(field);
	if (!previews.has(key)) {
		const { extensions } = compileRegistry(field);
		const { kirbytag, kirbytagRaw, rawSource, taskItem, taskList } = tiptapContext.extensions;
		const [configuredKirbytag] = withRegistry([kirbytag], extensions, field.extensions);
		previews.set(key, {
			schema: getSchema(withRegistry([
				...coreExtensions(coreButtons),
				taskList,
				taskItem,
				kirbytagRaw,
				rawSource
			], extensions, field.extensions)),
			tags: configuredKirbytag.options.tags ?? []
		});
	}
	return previews.get(key);
};

const renderLine = (json, field) => {
	const { schema } = preview(field);
	const inline = [];
	Node.fromJSON(schema, json).descendants((node) => {
		if (!node.isTextblock) return true;
		if (inline.length > 0) inline.push(schema.text(' '));
		node.content.forEach((child) => inline.push(child.type.name === 'hardBreak' ? schema.text(' ') : child));
		return false;
	});
	return getHTMLFromFragment(Fragment.from(inline), schema);
};

const escapeHtml = (text) =>
	text.replace(/&(?!#?[0-9a-zA-Z]+;)|[<>]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[char]);

// A cell is one truncated line; a parser here would only be a second chance
// to disagree with the one the site renders with
const excerpt = (markdown) =>
	escapeHtml(
		markdown
			.replace(/^```[\s\S]*?^```/gm, ' ')
			.replace(/^\s{0,3}(#{1,6}\s+|>\s?|[-*+]\s+|\d+[.)]\s+)/gm, '')
			.replace(/^\s*([-*_])(\s*\1){2,}\s*$/gm, ' ')
			.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
			.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
			.replace(/(\*\*|__|~~|`)(.+?)\1/g, '$2')
			.replace(/(^|[^\\])[*_]([^*_]+)[*_]/g, '$1$2')
			.replace(/\\([\\`*_{}[\]()>#+\-.!|~])/g, '$1')
			.replace(/\s+/g, ' ')
			.trim()
	);

export default {
	mixins: [FieldPreview],
	inheritAttrs: false,
	props: {
		value: String
	},
	computed: {
		html() {
			const visual = this.field.kirbytags === false;
			let json;
			try {
				json = JSON.parse(this.value);
			} catch {
				// Markdown (format: markdown) or legacy plain-text value
				json = null;
			}
			try {
				const { tags } = preview(this.field);
				return decorateKirbyTags(json ? renderLine(json, this.field) : excerpt(this.value ?? ''), visual, tags);
			} catch {
				// Unknown node or broken extension — show raw value, don't crash the table.
				return escapeHtml(this.value ?? '');
			}
		},
		text() {
			return this.$h(this.html);
		}
	},
	watch: {
		html() {
			this.$nextTick(this.mountPills);
		}
	},
	mounted() {
		this.mountPills();
	},
	unmounted() {
		this.unmountPills();
	},
	methods: {
		mountPills() {
			this.unmountPills();

			const model = this.$panel.view.props.api;

			this.pills = [...this.$el.querySelectorAll('[data-kirbytag]')].map((slot) => ({
				slot,
				stop: watchEffect(() => {
					const { title, props } = pill(slot.dataset.kirbytag, model, this.field.kirbytagAttributes);
					const vnode = h(Pill, props);
					vnode.appContext = this.$.appContext;
					render(vnode, slot);
					slot.title = title ?? '';
				})
			}));
		},
		unmountPills() {
			for (const { slot, stop } of this.pills ?? []) {
				stop();
				render(null, slot);
			}
			this.pills = [];
		}
	}
};
</script>

<style>
.k-tiptap-field-preview {
	padding: 0.375rem var(--table-cell-padding);

	.k-text {
		overflow-x: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.kirbytag {
		border-radius: var(--rounded);
		color: light-dark(var(--color-yellow-900), inherit);
		background: light-dark(var(--color-yellow-200), var(--color-yellow-800));
	}

	.tiptap-kirbytag img {
		border-radius: 0;
	}
}
</style>
