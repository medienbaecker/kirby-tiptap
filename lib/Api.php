<?php

namespace Medienbaecker\Tiptap;

use Kirby\Cms\File;
use Kirby\Exception\Exception;
use Kirby\Text\KirbyTag;
use Kirby\Uuid\Uuid;

/**
 * Tiptap field API endpoints
 */
class Api
{
	/**
	 * Get API endpoint definitions
	 */
	public static function endpoints(): array
	{
		return [
			[
				'pattern' => 'upload',
				'method'  => 'POST',
				'action'  => function () {
					$field   = $this->field();
					$uploads = $field->uploads();

					return $field->upload($this, $uploads, fn($file, $parent) => [
						'filename' => $file->filename(),
						'dragText' => Api::processKirbyTag($file->panel()->dragText(
							absolute: $field->model()::class !== $parent::class || $field->model()->is($parent) === false
						), Field::getUuidConfig(), $field->model()),
					]);
				}
			],
			[
				'pattern' => 'process-kirbytag',
				'method' => 'POST',
				'action' => function () {
					$kirbyTag = $this->requestBody('kirbyTag');

					// Get UUID configuration from Field helper
					$uuid = Field::getUuidConfig();

					// Process the KirbyTag to convert UUIDs if needed
					$processedText = Api::processKirbyTag($kirbyTag, $uuid, $this->field()->model());

					return ['text' => $processedText];
				}
			],
			[
				'pattern' => 'resolve-kirbytag',
				'method' => 'POST',
				'action' => function () {
					$reference = $this->requestBody('reference');
					$type = $this->requestBody('type');

					return Api::resolveKirbyTagReference($reference, $type, $this->field()->model());
				}
			],
			[
				'pattern' => 'to-markdown',
				'method' => 'POST',
				'action' => function () {
					$document = $this->requestBody('document');
					$buttons = $this->requestBody('buttons');
					$markdown = Field::store($document, 'markdown', true, Field::buttons(is_array($buttons) ? $buttons : []), $this->kirby());

					return ['markdown' => $markdown === $document ? null : $markdown];
				}
			],
			[
				'pattern' => 'from-markdown',
				'method' => 'POST',
				'action' => function () {
					$markdown = $this->requestBody('markdown');
					$buttons = $this->requestBody('buttons');
					$document = MarkdownParser::parseInline(
						is_string($markdown) ? $markdown : '',
						Field::buttons(is_array($buttons) ? $buttons : []),
						Field::markdownOptions($this->kirby())
					);

					return ['document' => json_encode($document, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)];
				}
			],
			[
				'pattern' => 'check-kirbytags',
				'method' => 'POST',
				'action' => function () {
					$references = $this->requestBody('references') ?? [];
					$model = $this->field()->model();
					$results = [];

					foreach ($references as $ref) {
						$reference = $ref['reference'] ?? '';
						$type = $ref['type'] ?? '';

						try {
							Api::resolveKirbyTagReference($reference, $type, $model);
							$results[$reference] = true;
						} catch (\Throwable) {
							$results[$reference] = false;
						}
					}

					return ['results' => $results];
				}
			]
		];
	}

	/**
	 * Process KirbyTag, converting UUIDs based on configuration
	 * Uses Kirby's KirbyTag::parse() for proper attribute handling
	 */
	public static function processKirbyTag($kirbyTag, $uuid, $model)
	{
		if (!$kirbyTag) {
			return $kirbyTag;
		}

		try {
			$tag = KirbyTag::parse($kirbyTag);
		} catch (\Throwable) {
			// Not a valid KirbyTag — return as-is
			return $kirbyTag;
		}

		// Only process link, image, file, video tags
		if (!in_array($tag->type, ['link', 'image', 'file', 'video'])) {
			return $kirbyTag;
		}

		$modified = false;

		// Convert main value if it's a UUID
		if (Uuid::is($tag->value, 'page') && !$uuid['pages']) {
			$tag->value = static::convertPageUuidToId($tag->value);
			$modified = true;
		}
		if (Uuid::is($tag->value, 'file') && !$uuid['files']) {
			$tag->value = static::convertFileUuidToFilename($tag->value, $model);
			$modified = true;
		}

		// Check attributes for UUIDs too (e.g., 'link' attr in image tags)
		foreach ($tag->attrs as $key => $value) {
			if (Uuid::is($value, 'page') && !$uuid['pages']) {
				$tag->attrs[$key] = static::convertPageUuidToId($value);
				$modified = true;
			}
			if (Uuid::is($value, 'file') && !$uuid['files']) {
				$tag->attrs[$key] = static::convertFileUuidToFilename($value, $model);
				$modified = true;
			}
		}

		if (!$modified) {
			return $kirbyTag;
		}

		return static::rebuildKirbyTag($tag);
	}

	/**
	 * Rebuild a KirbyTag string from parsed components
	 */
	private static function rebuildKirbyTag(KirbyTag $tag): string
	{
		$parts = [$tag->type . ': ' . $tag->value];
		foreach ($tag->attrs as $key => $value) {
			if ($value !== null) {
				$parts[] = $key . ': ' . $value;
			}
		}
		return '(' . implode(' ', $parts) . ')';
	}

	/**
	 * Convert page UUID to id
	 * @param string $pageUuid The page UUID (e.g., "page://abc123")
	 * @return string The page id or original UUID if conversion fails
	 */
	private static function convertPageUuidToId($pageUuid)
	{
		try {
			$page = Uuid::from($pageUuid)?->model();
			return $page ? $page->id() : $pageUuid;
		} catch (Exception) {
			// UUID not resolvable — return original reference
			return $pageUuid;
		}
	}

	/**
	 * Convert file UUID to filename
	 * @param string $fileUuid The file UUID (e.g., "file://xyz789")
	 * @return string The filename or original UUID if conversion fails
	 */
	private static function convertFileUuidToFilename($fileUuid, $model)
	{
		try {
			$file = Uuid::from($fileUuid)?->model();
			if ($file === null) {
				return $fileUuid;
			}
			$found = static::tagFile($file->filename(), $model);
			return $found?->is($file) ? $file->filename() : $file->id();
		} catch (Exception) {
			// UUID not resolvable — return original reference
			return $fileUuid;
		}
	}

	/**
	 * Resolve a KirbyTag reference to a Panel URL
	 *
	 * @param string $reference The reference value (UUID, slug, filename, URL)
	 * @param string $type The KirbyTag type (link, image, file, video)
	 * @param mixed $model The parent model for context (resolving filenames)
	 * @return array{panelUrl?: string, url?: string, type: string, id?: string}
	 */
	public static function resolveKirbyTagReference(string $reference, string $type, $model): array
	{
		// External URLs
		if (str_starts_with($reference, 'http://') || str_starts_with($reference, 'https://')) {
			return ['url' => $reference, 'type' => 'external'];
		}

		// Page UUID (page://xxx)
		if (Uuid::is($reference, 'page')) {
			try {
				$page = Uuid::from($reference)?->model();
				if ($page) {
					return ['panelUrl' => $page->panel()->path(), 'type' => 'page'];
				}
			} catch (\Throwable) {
				// Fall through to error
			}
			throw new Exception(message: 'Page not found');
		}

		// File UUID (file://xxx)
		if (Uuid::is($reference, 'file')) {
			try {
				$file = Uuid::from($reference)?->model();
				if ($file) {
					$parentPath = $file->parent()->panel()->path();
					return [
						'panelUrl' => $parentPath . '/files/' . $file->filename(),
						'type' => 'file',
						'id' => static::filePickerId($file),
					];
				}
			} catch (\Throwable) {
				// Fall through to error
			}
			throw new Exception(message: 'File not found');
		}

		// File/image/video tags with a filename (has file extension)
		if (in_array($type, ['image', 'file', 'video']) && preg_match('/\.\w+$/', $reference)) {
			$file = static::tagFile($reference, $model);
			if ($file) {
				$parentPath = $file->parent()->panel()->path();
				return [
					'panelUrl' => $parentPath . '/files/' . $file->filename(),
					'type' => 'file',
					'id' => static::filePickerId($file),
				];
			}
			throw new Exception(message: 'File not found');
		}

		// Page slug/id (for link tags or anything that looks like a page reference)
		$page = kirby()->page($reference);
		if ($page) {
			return ['panelUrl' => $page->panel()->path(), 'type' => 'page'];
		}

		throw new Exception(message: 'Reference could not be resolved');
	}

	/**
	 * The file Kirby finds for a filename or id in a KirbyTag of the model
	 */
	private static function tagFile(string $reference, $model): File|null
	{
		return (new KirbyTag('file', $reference, [], ['parent' => $model]))->file($reference);
	}

	/**
	 * The id Kirby's file picker selects a file by
	 */
	private static function filePickerId($file): string
	{
		return $file->uuid()?->toString() ?? $file->id();
	}
}
