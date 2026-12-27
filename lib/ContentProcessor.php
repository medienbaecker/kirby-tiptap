<?php

namespace Medienbaecker\Tiptap;

/**
 * Processes and cleans Tiptap content structure
 * Handles content normalization and inline mode processing
 */
class ContentProcessor
{
	/**
	 * Drops nodes and marks the editor can't have stored: rendered HTML
	 * (`kirbyTag`) and types that would leave the `tiptap/` snippets
	 */
	public static function storableNodes(array $nodes): array
	{
		$nodes = array_filter(
			$nodes,
			fn ($node) => is_string($node['type'] ?? null) && preg_match('/^(?!kirbyTag$)\w[\w-]*$/D', $node['type']) === 1
		);

		return array_map(function (array $node): array {
			foreach (['content', 'marks'] as $key) {
				if (is_array($node[$key] ?? null) === true) {
					$node[$key] = static::storableNodes($node[$key]);
				}
			}
			return $node;
		}, array_values($nodes));
	}

	/**
	 * Clean list item content by removing unnecessary paragraph wrappers
	 * @param array $node Node to clean
	 * @return array Cleaned node
	 */
	public static function cleanListItemContent($node)
	{
		if (in_array($node['type'] ?? '', ['listItem', 'taskItem'], true) && isset($node['content'])) {
			$types = array_column($node['content'], 'type');
			if (array_shift($types) === 'paragraph' && array_diff($types, ['bulletList', 'orderedList', 'taskList']) === []) {
				$paragraph = array_shift($node['content']);
				$node['content'] = [...$paragraph['content'] ?? [], ...$node['content']];
			}
		}

		if (isset($node['content']) && is_array($node['content'])) {
			$node['content'] = array_map([static::class, 'cleanListItemContent'], $node['content']);
		}

		return $node;
	}

	/**
	 * Process inline mode by flattening paragraphs
	 * @param array $json Content array to process
	 * @return array Processed content array
	 */
	public static function processInlineMode($json)
	{
		$newContent = [];
		foreach ($json['content'] as $index => $node) {
			if ($node['type'] === 'paragraph') {
				// Add line break between paragraphs
				if ($index > 0) {
					$newContent[] = ['type' => 'hardBreak'];
				}
				// Add all content from the paragraph
				if (isset($node['content'])) {
					foreach ($node['content'] as $content) {
						$newContent[] = $content;
					}
				}
			} else {
				$newContent[] = $node;
			}
		}

		return [
			'type' => 'inline',
			'content' => $newContent
		];
	}

	/**
	 * Apply heading offset to content nodes
	 * @param array $nodes Array of nodes to process
	 * @param int $offset Heading level offset to apply
	 * @return array Processed nodes
	 */
	public static function applyHeadingOffset($nodes, $offset)
	{
		if ($offset <= 0) {
			return $nodes;
		}

		foreach ($nodes as &$node) {
			if (!is_array($node)) {
				continue;
			}

			if (isset($node['type']) && $node['type'] === 'heading') {
				$currentLevel = $node['attrs']['level'] ?? 1;
				$node['attrs']['level'] = min($currentLevel + $offset, 6);
			}

			if (isset($node['content']) && is_array($node['content'])) {
				$node['content'] = static::applyHeadingOffset($node['content'], $offset);
			}
		}

		return $nodes;
	}

	/**
	 * Validate JSON structure for Tiptap content
	 * @param mixed $json Content to validate
	 * @return bool Whether the JSON structure is valid
	 */
	public static function validateJsonStructure($json)
	{
		return is_array($json) && isset($json['content']) && is_array($json['content']);
	}

	/**
	 * Restructure content to prevent invalid HTML nesting.
	 *
	 * Browsers auto-close <p> tags when encountering block elements,
	 * creating empty paragraphs with unwanted margins. This splits
	 * paragraphs around block-level KirbyTag output to produce
	 * valid, predictable HTML structure.
	 *
	 * @param array $nodes Top-level content nodes
	 * @return array Restructured nodes
	 */
	public static function splitBlockContent(array $nodes): array
	{
		$blockPattern = '/^<(figure|div|table|video|audio|iframe|section|article|aside|blockquote|pre|ul|ol|dl|details|form|hr|script)[\s>\/]/i';
		$result = [];

		foreach ($nodes as $node) {
			if (!isset($node['type']) || $node['type'] !== 'paragraph' || empty($node['content'])) {
				if (is_array($node['content'] ?? null)) {
					$node['content'] = static::splitBlockContent($node['content']);
				}
				$result[] = $node;
				continue;
			}

			$hasBlockKirbyTag = false;
			foreach ($node['content'] as $child) {
				if (static::isBlockKirbyTag($child, $blockPattern)) {
					$hasBlockKirbyTag = true;
					break;
				}
			}

			if (!$hasBlockKirbyTag) {
				$result[] = $node;
				continue;
			}

			array_push($result, ...static::splitParagraph($node, $blockPattern));
		}

		return $result;
	}

	/**
	 * @param array $child Content node to check
	 * @param string $blockPattern Regex for block elements
	 * @return bool
	 */
	private static function isBlockKirbyTag(array $child, string $blockPattern): bool
	{
		return ($child['type'] ?? '') === 'kirbyTag' &&
			isset($child['attrs']['content']) &&
			preg_match($blockPattern, trim($child['attrs']['content']));
	}

	/**
	 * @param array $node Paragraph node to split
	 * @param string $blockPattern Regex for block elements
	 * @return array Split nodes
	 */
	private static function splitParagraph(array $node, string $blockPattern): array
	{
		$result = [];
		$attrs = $node['attrs'] ?? [];
		$currentContent = [];

		foreach ($node['content'] as $child) {
			if (static::isBlockKirbyTag($child, $blockPattern)) {
				$result[] = ['type' => 'paragraph', 'attrs' => $attrs, 'content' => static::trimContent($currentContent)];
				$currentContent = [];
				$result[] = $child;
			} else {
				$currentContent[] = $child;
			}
		}

		$result[] = ['type' => 'paragraph', 'attrs' => $attrs, 'content' => static::trimContent($currentContent)];

		return array_values(array_filter($result, fn ($node) => $node['type'] !== 'paragraph' || $node['content'] !== []));
	}

	/**
	 * Drops the breaks and spaces between a text and a block
	 */
	private static function trimContent(array $nodes): array
	{
		$blank = fn ($node) => $node['type'] === 'hardBreak' || trim($node['text'] ?? $node['attrs']['content'] ?? '-') === '';

		while ($nodes !== [] && $blank($nodes[0])) {
			array_shift($nodes);
		}
		while ($nodes !== [] && $blank(end($nodes))) {
			array_pop($nodes);
		}

		return $nodes;
	}
}
