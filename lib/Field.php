<?php

namespace Medienbaecker\Tiptap;

use Kirby\Cms\File;
use Kirby\Cms\ModelWithContent;
use Kirby\Panel\Ui\Item\FileItem;
use Kirby\Panel\Ui\Item\PageItem;
use Kirby\Text\KirbyTag;
use Kirby\Toolkit\V;
use Kirby\Uuid\Uuid;

/**
 * Tiptap field configuration and props
 */
class Field
{
	public const DEFAULT_BUTTONS = [
		['headings' => [1, 2, 3]],
		'|',
		'bold',
		'italic',
		'|',
		'link',
		'file',
		'|',
		'bulletList',
		'orderedList',
	];

	public static function buttons(array|bool|null $buttons): array
	{
		if ($buttons === false) {
			return [];
		}

		if (is_array($buttons) === false) {
			return static::DEFAULT_BUTTONS;
		}

		return array_map(
			fn ($button) => $button === 'headings' ? ['headings' => [1, 2, 3]] : $button,
			$buttons
		);
	}

	/**
	 * Save transform for markdown fields: Tiptap JSON becomes markdown.
	 * Inexpressible docs stay JSON and converge on a later save
	 */
	public static function store(mixed $value, string $format, bool $inline, array $buttons, \Kirby\Cms\App $kirby)
	{
		if ($format !== 'markdown' || is_string($value) === false || trim($value) === '') {
			return $value;
		}

		$decoded = json_decode($value, true);
		if (is_array($decoded) === false || ($decoded['type'] ?? null) !== 'doc') {
			return $value;
		}

		if (MarkdownSerializer::findUnsupportedNodes($decoded) !== []) {
			return $value;
		}

		return MarkdownSerializer::serialize(
			$decoded,
			static::kirbytagAttributes($kirby),
			$inline,
			$buttons,
			static::markdownOptions($kirby)
		) ?? $value;
	}

	/**
	 * Panel items (as Kirby's items requests return them) for the files and pages
	 * that media tags and page/file links point to, keyed by tag
	 */
	public static function modelItems(array $tags, ModelWithContent $parent): array
	{
		$items = [];

		foreach ($tags as $text) {
			$tag   = KirbyTag::parse($text, ['parent' => $parent]);
			$model = match (true) {
				Uuid::is($tag->value, ['page', 'file']) => Uuid::from($tag->value)?->model(lazy: true),
				$tag->type === 'link', V::url($tag->value) => null,
				default => $tag->file($tag->value),
			};

			if ($model?->isListable() === true) {
				$item = $model instanceof File ? new FileItem($model) : new PageItem($model);
				$items[$text] = $item->props();
			}
		}

		return $items;
	}

	/**
	 * Media tags and page/file links in a Tiptap JSON value
	 */
	public static function modelTags(mixed $value): array
	{
		$doc  = is_string($value) ? json_decode($value, true) : null;
		$tags = [];

		if (is_array($doc) === false) {
			return [];
		}

		array_walk_recursive($doc, function ($text, $key) use (&$tags) {
			if ($key === 'text' && is_string($text)) {
				preg_match_all('/\((?:image|file|video):(?:[^()]|\([^()]*\))*\)|\(link:\s*(?:page|file):\/\/(?:[^()]|\([^()]*\))*\)/i', $text, $matches);
				array_push($tags, ...$matches[0]);
			}
		});

		return array_values(array_unique($tags));
	}

	/**
	 * Load transform for markdown fields: the mirror of store()
	 */
	public static function load(mixed $value, string $format, bool $inline, array $buttons, \Kirby\Cms\App $kirby): mixed
	{
		if (is_string($value) === false || trim($value) === '') {
			return $value;
		}

		$decoded = json_decode($value, true);
		if (is_array($decoded) === true && ($decoded['type'] ?? null) === 'doc') {
			return static::rename($decoded, $value);
		}

		if ($format !== 'markdown') {
			return $value;
		}

		$parse = $inline ? MarkdownParser::parseInline(...) : MarkdownParser::parse(...);

		return json_encode(
			$parse($value, $buttons, static::markdownOptions($kirby)),
			JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR
		);
	}

	public static function markdownOptions(\Kirby\Cms\App $kirby): array
	{
		return [
			'breaks' => $kirby->option('markdown.breaks', true),
			'extra' => $kirby->option('markdown.extra', false),
			'safe' => $kirby->option('markdown.safe', false),
		];
	}

	/**
	 * The editor drops a node type it does not know, so a document stored under
	 * the old name would lose its content
	 */
	private static function rename(array $doc, string $original): string
	{
		$renamed = false;

		$walk = function (array $node) use (&$walk, &$renamed): array {
			if (($node['type'] ?? null) === 'rawMarkdownTable') {
				$node['type'] = 'rawSource';
				$renamed = true;
			}
			if (isset($node['content']) && is_array($node['content'])) {
				$node['content'] = array_map($walk, $node['content']);
			}
			return $node;
		};

		$doc = $walk($doc);

		return $renamed
			? json_encode($doc, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)
			: $original;
	}

	/**
	 * Map of tag name => registered attribute names, so the Panel and
	 * the CLI converter split attributes exactly like KirbyTag::parse()
	 */
	public static function kirbytagAttributes(\Kirby\Cms\App $kirby): array
	{
		$tags = [];
		foreach ($kirby->extensions('tags') as $name => $tag) {
			$tags[$name] = $tag['attr'] ?? [];
		}
		return $tags + array_map(fn ($name) => $tags[$name] ?? [], KirbyTag::$aliases);
	}

	/**
	 * Get UUID configuration from plugin options
	 * @return array UUID configuration with 'pages' and 'files' keys
	 */
	public static function getUuidConfig(): array
	{
		$globalUuid = option('content.uuid', true); // Kirby's global UUID setting
		$pluginConfig = option('medienbaecker.tiptap.uuid');

		// If no plugin config, use global setting for both
		if ($pluginConfig === null) {
			return [
				'pages' => $globalUuid !== false,
				'files' => $globalUuid !== false
			];
		}

		// If simple boolean, apply to both
		if (is_bool($pluginConfig)) {
			return [
				'pages' => $pluginConfig,
				'files' => $pluginConfig
			];
		}

		// If array, use individual settings with global fallback
		return [
			'pages' => $pluginConfig['pages'] ?? ($globalUuid !== false),
			'files' => $pluginConfig['files'] ?? ($globalUuid !== false)
		];
	}
}
