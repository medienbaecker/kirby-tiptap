<?php

declare(strict_types=1);

namespace Medienbaecker\Tiptap;

use Kirby\Text\KirbyTag;

class MarkdownParser
{
	private const MARKS = [
		'strong' => 'bold',
		'b' => 'bold',
		'em' => 'italic',
		'i' => 'italic',
		'del' => 'strike',
		's' => 'strike',
	];

	private const HEADINGS = ['h1' => 1, 'h2' => 2, 'h3' => 3, 'h4' => 4, 'h5' => 5, 'h6' => 6];

	private const CONSTRUCTS = [
		'blockquote' => 'blockquote',
		'pre' => 'codeBlock',
		'ul' => 'bulletList',
		'ol' => 'orderedList',
		'hr' => 'horizontalRule',
	];

	public function __construct(private ParsedownTree $parsedown) {}

	public static function parse(string $markdown, array $buttons, array $options = []): array
	{
		$parser = new static(static::parsedown(static::disabled($buttons), $options));
		return [
			'type' => 'doc',
			'content' => $parser->blocks($parser->parsedown->blocks($markdown)),
		];
	}

	/**
	 * Markdown that Kirby renders inline, such as a KirbyTag attribute:
	 * no block syntax, one paragraph
	 */
	public static function parseInline(string $markdown, array $buttons, array $options = []): array
	{
		$parser = new static(static::parsedown(static::disabled($buttons), $options));
		$content = $parser->content($parser->parsedown->inlines($markdown));

		return [
			'type' => 'doc',
			'content' => $content === [] ? [] : [['type' => 'paragraph', 'content' => $content]],
		];
	}

	// Kirby's defaults, not Parsedown's: breaks is true
	private static function parsedown(array $disabled, array $options): ParsedownTree
	{
		$options = [...['breaks' => true, 'extra' => false, 'safe' => false], ...$options];

		$parsedown = $options['extra'] === true
			? new TiptapParsedownExtra()
			: new TiptapParsedown();

		$parsedown->setBreaksEnabled($options['breaks']);
		$parsedown->setSafeMode($options['safe']);
		$parsedown->setDisabled($disabled);

		return $parsedown;
	}

	private static function disabled(array $buttons): array
	{
		$names = [];
		$headings = false;
		foreach ($buttons as $button) {
			if (is_string($button)) {
				$names[$button] = true;
				continue;
			}
			if (is_array($button) === false) {
				continue;
			}
			if (array_key_exists('headings', $button)) {
				$headings = true;
			}
			if (isset($button['type']) && is_string($button['type'])) {
				$names[$button['type']] = true;
			}
		}

		$off = [];
		if ($headings === false) {
			$off['heading'] = true;
		}
		foreach ([...self::CONSTRUCTS, 'bold', 'italic', 'strike', 'code', 'link'] as $name) {
			if (isset($names[$name]) === false) {
				$off[$name] = true;
			}
		}
		return $off;
	}

	private function off(string $construct): bool
	{
		return $this->parsedown->isDisabled($construct);
	}

	private function resolve(array $element): array
	{
		if (isset($element['handler']) === false) {
			return $element['elements'] ?? (isset($element['element']) ? [$element['element']] : []);
		}
		$handler = $element['handler'];
		$resolved = $this->parsedown->call(
			is_array($handler) ? $handler['function'] : $handler,
			is_array($handler) ? $handler['argument'] : ($element['text'] ?? '')
		);
		return is_array($resolved) ? $resolved : [];
	}

	private function sourceBlock(string $source): array
	{
		return [
			'type' => 'rawSource',
			'content' => [['type' => 'text', 'text' => $source]],
		];
	}

	private function textNode(string $text, array $marks): array
	{
		return ['type' => 'text', 'text' => $text] + ($marks !== [] ? ['marks' => $marks] : []);
	}

	private function merge(array $nodes): array
	{
		$out = [];
		foreach ($nodes as $node) {
			$last = $out === [] ? null : array_key_last($out);
			if (
				$last !== null
				&& ($node['type'] ?? '') === 'text'
				&& ($out[$last]['type'] ?? '') === 'text'
				&& ($node['marks'] ?? []) == ($out[$last]['marks'] ?? [])
			) {
				$out[$last]['text'] .= $node['text'];
				continue;
			}
			$out[] = $node;
		}
		return $out;
	}

	private function breaks(array $nodes): array
	{
		$nodes = $this->merge($nodes);
		$out = [];
		$afterBreak = false;
		foreach ($nodes as $node) {
			if (($node['type'] ?? '') === 'hardBreak') {
				$afterBreak = true;
				$out[] = $node;
				continue;
			}
			if ($afterBreak && ($node['type'] ?? '') === 'text' && str_starts_with((string)$node['text'], "\n")) {
				$node['text'] = substr((string)$node['text'], 1);
				if ($node['text'] === '') {
					$afterBreak = false;
					continue;
				}
			}
			$afterBreak = false;
			$out[] = $node;
		}
		return $this->merge($out);
	}

	private function plain(array $nodes): array
	{
		if (count($nodes) === 1 && ($nodes[0]['type'] ?? '') === 'hardBreak') {
			return [$this->textNode((string)($nodes[0]['_raw'] ?? '<br>'), [['type' => 'kirbytagRaw']])];
		}
		foreach ($nodes as $index => $node) {
			unset($nodes[$index]['_raw']);
		}
		return array_values($nodes);
	}

	private function content(array $elements): array
	{
		return $this->plain($this->breaks($this->decodeEntities($this->inline($elements))));
	}

	private function decodeEntities(array $nodes): array
	{
		$runs = [];
		foreach ($nodes as $index => $node) {
			$last = array_key_last($runs);
			$previous = $last === null ? null : $nodes[$runs[$last][array_key_last($runs[$last])]];
			if (
				($node['type'] ?? null) === 'text'
				&& ($previous['type'] ?? null) === 'text'
				&& ($previous['marks'] ?? []) == ($node['marks'] ?? [])
			) {
				$runs[$last][] = $index;
			} else {
				$runs[] = [$index];
			}
		}

		$out = [];
		foreach ($runs as $run) {
			$text = '';
			$spans = [];
			foreach ($run as $index) {
				$spans[] = [strlen($text), strlen($text) + strlen($nodes[$index]['text'] ?? ''), $nodes[$index]];
				$text .= $nodes[$index]['text'] ?? '';
			}

			$code = in_array(['type' => 'code'], $spans[0][2]['marks'] ?? []);
			$ranges = $code ? [] : MarkdownSerializer::sourceRanges($text, null);

			foreach ($spans as [$start, $end, $node]) {
				$inSource = isset($node['_entity']) && array_filter(
					$ranges,
					fn ($range) => $start < $range[1] && $end > $range[0]
				) !== [];
				$out[] = $inSource
					? $this->textNode($node['_entity'], [...($node['marks'] ?? []), ['type' => 'kirbytagRaw']])
					: array_diff_key($node, ['_entity' => true]);
			}
		}

		return $out;
	}

	private function inline(array $elements, array $marks = []): array
	{
		$out = [];
		foreach ($elements as $element) {
			if (isset($element['rawHtml'])) {
				$html = (string)$element['rawHtml'];
				if (preg_match('/^<br\s*\/?>$/i', $html) === 1) {
					$out[] = ['type' => 'hardBreak', '_raw' => $html];
					continue;
				}
				$out[] = $this->textNode($html, [...$marks, ['type' => 'kirbytagRaw']]);
				continue;
			}

			$name = $element['name'] ?? null;

			if ($name === null) {
				if (array_key_exists('text', $element)) {
					if ($element['text'] !== '') {
						$out[] = $this->textNode((string)$element['text'], $marks)
							+ (isset($element['_entity']) ? ['_entity' => $element['_entity']] : []);
					}
					continue;
				}
				foreach ($this->inline($element['elements'] ?? [], $marks) as $node) {
					$out[] = $node;
				}
				continue;
			}

			if (isset(self::MARKS[$name])) {
				$next = [...$marks, ['type' => self::MARKS[$name]]];
				foreach ($this->inline($this->resolve($element), $next) as $node) {
					$out[] = $node;
				}
				continue;
			}

			if ($name === 'code') {
				$out[] = $this->textNode((string)($element['text'] ?? ''), [...$marks, ['type' => 'code']]);
				continue;
			}

			if ($name === 'br') {
				$out[] = ['type' => 'hardBreak'];
				continue;
			}

			if ($name === 'a') {
				$href = (string)($element['attributes']['href'] ?? '');
				$label = MarkdownSerializer::linkLabel($this->merge($this->inline($this->resolve($element))));
				$attrs = $element['attributes'] ?? [];
				unset($attrs['href']);
				$tag = MarkdownSerializer::linkTag($href, $label, $attrs);
				$source = $element['_src'] ?? $tag;
				$out[] = $this->textNode(
					$this->off('link') === false && ($label === $href || $this->keepsLabel($tag, $label)) ? $tag : $source,
					[...$marks, ['type' => 'kirbytagRaw']]
				);
				continue;
			}

			foreach ($this->inline($this->resolve($element), $marks) as $node) {
				$out[] = $node;
			}
		}
		return $out;
	}

	private function keepsLabel(string $tag, string $label): bool
	{
		$parsed = KirbyTag::parse($tag);

		return $label !== ''
			&& preg_match('/`|!\[|\n/', $label) === 0
			&& MarkdownSerializer::findKirbyTagRanges($tag) === [[0, strlen($tag)]]
			&& ($parsed->text ?? $parsed->value) === $label;
	}

	private function blocks(array $elements): array
	{
		$out = [];
		foreach ($elements as $element) {
			$name = $element['name'] ?? null;

			// A reference definition leaves nothing behind
			if (
				$name === null
				&& isset($element['rawHtml']) === false
				&& isset($element['elements']) === false
				&& isset($element['handler']) === false
				&& array_key_exists('text', $element) === false
			) {
				continue;
			}

			if ($name === null && isset($element['rawHtml'])) {
				$out[] = $this->sourceBlock(rtrim((string)$element['rawHtml']));
				continue;
			}

			if ($name === 'p' || $name === null) {
				$content = $this->content($this->resolve($element));
				$out[] = ['type' => 'paragraph'] + ($content !== [] ? ['content' => $content] : []);
				continue;
			}

			$level = self::HEADINGS[$name] ?? null;
			$construct = $level === null ? self::CONSTRUCTS[$name] ?? null : 'heading';

			if ($construct === null || $this->off($construct) || ($level !== null && isset($element['attributes']))) {
				$out[] = $this->sourceBlock(rtrim($element['_src']));
				continue;
			}

			if ($level !== null) {
				$out[] = [
					'type' => 'heading',
					'attrs' => ['level' => $level],
					'content' => $this->content($this->resolve($element)),
				];
				continue;
			}

			if ($name === 'blockquote') {
				$out[] = ['type' => 'blockquote', 'content' => $this->blocks($this->resolve($element)) ?: [['type' => 'paragraph']]];
				continue;
			}

			if ($name === 'hr') {
				$out[] = ['type' => 'horizontalRule'];
				continue;
			}

			if ($name === 'pre') {
				$code = $element['element'] ?? [];
				$class = (string)($code['attributes']['class'] ?? '');
				$text = (string)($code['text'] ?? '');
				$out[] = [
					'type' => 'codeBlock',
					'attrs' => ['language' => str_starts_with($class, 'language-') ? substr($class, 9) : null],
				] + ($text !== '' ? ['content' => [['type' => 'text', 'text' => $text]]] : []);
				continue;
			}

			if ($name === 'ul' || $name === 'ol') {
				$items = [];
				foreach ($element['elements'] ?? [] as $item) {
					$inner = $this->blocks($this->resolve($item));
					$items[] = [
						$inner !== [] ? $inner : [['type' => 'paragraph']],
						(string)($item['handler']['argument'][0] ?? ''),
					];
				}

				if ($name === 'ol') {
					$out[] = [
						'type' => 'orderedList',
						'attrs' => ['start' => (int)($element['attributes']['start'] ?? 1)],
						'content' => array_map(fn ($item) => ['type' => 'listItem', 'content' => $item[0]], $items),
					];
					continue;
				}

				foreach ($this->lists($items) as $list) {
					$out[] = $list;
				}
				continue;
			}
		}
		return $out;
	}

	// Parsedown has no task list syntax, so "[ ] " reaches us as plain text
	private function checkbox(array $content, string $source): ?bool
	{
		$first = $content[0]['content'][0] ?? null;
		if (($content[0]['type'] ?? '') !== 'paragraph' || ($first['type'] ?? '') !== 'text') {
			return null;
		}
		if (preg_match('/^\[([ xX])\]\s+/', $source, $match) !== 1) {
			return null;
		}
		return $match[1] !== ' ';
	}

	private function strip(array $content): array
	{
		$content[0]['content'][0]['text'] = preg_replace(
			'/^\[[ xX]\]\s+/',
			'',
			(string)$content[0]['content'][0]['text']
		);
		if ($content[0]['content'][0]['text'] === '') {
			array_shift($content[0]['content']);
		}
		return $content;
	}

	private function lists(array $items): array
	{
		$out = [];
		$run = [];
		$runIsTask = null;

		$flush = function () use (&$out, &$run, &$runIsTask): void {
			if ($run === []) {
				return;
			}
			$out[] = ['type' => $runIsTask ? 'taskList' : 'bulletList', 'content' => $run];
			$run = [];
		};

		foreach ($items as [$content, $source]) {
			$checked = $this->checkbox($content, $source);
			$isTask = $checked !== null;
			if ($runIsTask !== null && $isTask !== $runIsTask) {
				$flush();
			}
			$runIsTask = $isTask;
			$run[] = $isTask
				? ['type' => 'taskItem', 'attrs' => ['checked' => $checked], 'content' => $this->strip($content)]
				: ['type' => 'listItem', 'content' => $content];
		}
		$flush();

		return $out;
	}
}
