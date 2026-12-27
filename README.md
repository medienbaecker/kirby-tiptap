# Kirby Tiptap

A rich text field for [Kirby](https://getkirby.com), built on [Tiptap](https://tiptap.dev). The content file gets Markdown with KirbyTags, like a textarea field.

<img src=".github/panel-overview.png" width="907" alt="A focused Tiptap field with a heading, bold and italic text, inline code, KirbyTags shown as pills for a page, an image, a PDF, an email address and a link, and a visible soft hyphen and non-breaking spaces.">

## Installation

```bash
composer require medienbaecker/kirby-tiptap
```

Requires Kirby 6+ and PHP 8.3+. For Kirby 5, use version 1 (`composer require medienbaecker/kirby-tiptap:^1`). Without Composer, copy this repository to `site/plugins/tiptap`.

## Quick start

```yml
fields:
  text:
    type: tiptap
```

```php
<?= $page->text()->kirbytext() ?>
```

## Toolbar

<img src=".github/panel-toolbar.png" width="907" alt="A Tiptap field with every toolbar button: headings, bold, italic, strike, code, link, file, lists, blockquote, code block, horizontal rule and remove formatting.">

```yml
buttons:
  # Default
  - headings:
      - 1
      - 2
      - 3
  - bold
  - italic
  - link
  - file
  - bulletList
  - orderedList
  # More
  - strike
  - code
  - codeBlock
  - blockquote
  - horizontalRule
  - removeFormatting
  - taskList # format: json only
  - "|"      # divider
```

With `inline: true` the field has no paragraphs and hides the block buttons. Render it with `kirbytextInline()`.

<img src=".github/panel-inline.png" width="907" alt="An inline field: only bold, italic, link and file buttons.">

## KirbyTags as pills

Image, file, video, link, email and tel tags show as pills, like in Kirby's link field. A pill turns red when its page or file is gone. Other tags, such as `(date: year)` or tags from your own plugins, stay text unless [an extension](#changing-a-built-in) makes them pills.

<img src=".github/panel-pill-states.png" width="907" alt="Pills for a short URL, a long URL shortened to its host and last segment, an email address, a missing image in red and a phone number.">

Click a file or link pill to edit it. Drag a pill to move it. Right-click it to open the link, or the page or file in the Panel. With the keyboard, select it with the arrow keys and press Enter.

<img src=".github/panel-pill-selected.png" width="907" alt="The image pill selected, with an outline.">

To edit the tags as text, set `kirbytags: true` on the field, or `'medienbaecker.tiptap.kirbytags' => true` in the config. Cmd+Click on a tag then opens its page or file.

<img src=".github/panel-kirbytags-true.png" width="907" alt="The same text with kirbytags: true, the tags shown as highlighted text.">

## Link and file dialogs

The link dialog picks the right tag: `link`, `email`, `file` or `tel`. The file dialog inserts `image`, `video` or `file`. Both edit the tag under the cursor.

Add your own fields to the dialogs. Their names must be attributes of the tag, such as `alt`, `caption` or `class`.

Each tag takes its own attributes: only images have `alt`, and a phone link has no `target`. A field the tag can't hold is disabled and not written, so picking a PDF disables `alt`. Attributes that plugins add to a tag count too.

A `tiptap` field in the file dialog writes inline Markdown, for a caption. The link dialog can't use one: Kirby escapes link attributes. A value Kirby would read back differently, such as a parenthesis without its partner, marks its field as invalid.

<img src=".github/panel-link-dialog.png" width="380" alt="The link dialog with a custom Classes field."> <img src=".github/panel-file-dialog.png" width="380" alt="The file dialog with custom alt text and caption fields.">

```yml
links:
  options:
    - page
    - url
  fields:
    class:
      label: Classes
      type: checkboxes
      options:
        border: Border
        shadow: Shadow
files:
  query: page.images
  fields:
    caption:
      label: Caption
      type: textarea
```

## Drag, drop and paste

Drag pages and files from the Panel into the field. Drop or paste files from your computer to upload them, several at once. Pasted HTML links become link tags.

<img src=".github/panel-upload.png" width="704" alt="Kirby's upload dialog after pasting an image.">

```yml
uploads:
  template: image
  parent: site
# or
uploads: false
```

## Previews and blocks

Structure and object fields preview the text with pills.

<img src=".github/panel-preview.png" width="907" alt="A structure field whose table preview shows formatted text with pills.">

The plugin adds a `tiptap` block for the blocks field.

<img src=".github/panel-blocks.png" width="907" alt="A blocks field with a tiptap block with pills.">

## Special characters

Type `(-)` for a soft hyphen and `(_)` for a non-breaking space. The editor shows both.

<img src=".github/panel-special.png" width="907" alt="Soft hyphens shown as thin marks inside a long German compound, and a visible non-breaking space.">

## Keyboard shortcuts

`Mod` is Cmd on Mac and Ctrl elsewhere.

| Action | Shortcut |
| --- | --- |
| Bold, italic, code | `Mod+B`, `Mod+I`, `Mod+E` |
| Strike | `Mod+Shift+S` |
| Heading 1–6 | `Mod+Alt+1` to `Mod+Alt+6` |
| Bullet list, ordered list | `Mod+Shift+8`, `Mod+Shift+7` |
| Blockquote, code block | `Mod+Shift+B`, `Mod+Alt+C` |
| Link dialog | `Mod+K` |

## JSON format

The field stores Markdown by default. When a field holds something Markdown can't express, such as a custom node or attribute, it stores that field as Tiptap JSON instead, so nothing gets lost. To always store JSON, set `format: json` on the field, or `'medienbaecker.tiptap.format' => 'json'` in the config.

Render JSON with `tiptap()`, or `tiptapInline()` for inline fields. Both also render Markdown, so use them when a field may hold either:

```php
<?= $page->text()->tiptap() ?>
```

With `format: json`, they take options:

```php
echo $page->text()->tiptap([
  'offsetHeadings' => 1, // h1 becomes h2
  'allowHtml' => true,   // render HTML instead of escaping it
]);
```

JSON renders through snippets. To change the HTML of a node, copy its snippet from the plugin's `snippets/tiptap/` folder to `site/snippets/tiptap/`, or register it as `tiptap/heading` in your own plugin. For example `heading.php`:

```php
<?php
$id = Str::slug(Str::unhtml($content));

echo Html::tag('h' . (int)($attrs['level'] ?? 1), [$content, Html::tag('a', '#', ['href' => '#' . $id])], ['id' => $id]);
```

### Converting existing content

After changing a field's `format`, convert the stored content with the [Kirby CLI](https://github.com/getkirby/cli). Back up your content first, and check the result with a dry run:

```sh
kirby tiptap:convert --dry-run
kirby tiptap:convert

# only one page and its children
kirby tiptap:convert --page blog

# also writer and textarea fields
kirby tiptap:convert --all-fields
```

To move `writer` or `textarea` fields to `tiptap`, convert with `--all-fields` first and change their type afterwards. It converts every `writer` field on the top level of a blueprint, and every `textarea` field when the config sets `format` to `json`. The dry run lists them.

## Options

The field also takes Kirby's usual field options, such as `required`, `placeholder` and `maxlength`.

```yml
text:
  type: tiptap
  inline: true
  format: json
  kirbytags: true
  pretty: true # format: json only
```

```php
// site/config/config.php
'medienbaecker.tiptap' => [
  'format' => 'markdown',
  'kirbytags' => false,
  'uuid' => [ // UUIDs for dragged pages and files, defaults to content.uuid
    'pages' => false,
    'files' => true,
  ],
],
```

## Extensions

Plugins can add buttons, shortcuts and Tiptap extensions, and change the built-in ones. [`extension-examples/`](extension-examples) has working examples.

<img src=".github/panel-extensions.png" width="907" alt="A field with the callout example button and node, and a long word underlined by the long-words example.">

Register everything in your plugin's `index.js`:

```js
window.kirbyTiptap ??= {};
window.kirbyTiptap.registry ??= { extensions: [], buttons: [], shortcuts: [] };
```

### Buttons and shortcuts

```js
window.kirbyTiptap.registry.buttons.push({
	name: "signature",
	label: "Insert signature",
	icon: "pen",
	command: ({ editor }) => editor.chain().focus().insertContent("Lorem ipsum").run(),
});

window.kirbyTiptap.registry.shortcuts.push({
	name: "horizontalRule",
	keys: ["Mod-Shift-H"],
	command: ({ editor }) => editor.chain().focus().setHorizontalRule().run(),
});
```

Add `signature` to a field's `buttons`. Shortcuts work in every field that has the button for their command.

Buttons can also have:

| Option | Does |
| --- | --- |
| `activeCheck` | Shows the button as active when it returns `true`, e.g. `({ editor }) => editor.isActive("bold")` |
| `disabledCheck` | Disables the button when it returns `true` |
| `shortcut` | Shows a shortcut in the tooltip, e.g. `"Mod-Shift-H"`. Register the shortcut itself as above |
| `dropdown` | Opens a menu. Returns an array of `{ label, icon, click }` |

### Tiptap extensions

For nodes, marks and ProseMirror plugins, push a factory. It gets the field's own Tiptap and ProseMirror, so you don't bundle a second copy:

```js
window.kirbyTiptap.registry.extensions.push({
	name: "wordCount",
	create({ tiptap, pm, field, extensions, components, kirbytags }) {
		return tiptap.core.Extension.create({ name: "wordCount" /* … */ });
	},
	buttons: () => [/* buttons that belong to the extension */],
});
```

| Argument | Contains |
| --- | --- |
| `tiptap` | `core`: `Extension`, `Node`, `Mark`, `mergeAttributes`. `vue3`: `VueNodeViewRenderer`, `NodeViewWrapper` |
| `pm` | `state`: `Plugin`, `PluginKey`, `NodeSelection`, `TextSelection`. `view`: `Decoration`, `DecorationSet` |
| `field` | The field's props, such as `name`, `buttons` and `extensions`. In a pages or files section, the column's options; in a table block, empty |
| `extensions` | The built-in extensions by name, e.g. `kirbytag`, `bold`, `paragraph` |
| `components` | `KirbytagView`, the pill. `this.tag.item` is the page or file it shows; its default slot adds to the end of the label |
| `kirbytags` | `parse(text)` reads a tag, `target(text, model)` finds its page or file |

Custom nodes need a snippet to render on the frontend, see [JSON format](#json-format).

### Changing a built-in

An extension with a built-in's name replaces it in every field that uses it. Extend the original to change one part, like how pills look:

```js
window.kirbyTiptap.registry.extensions.push({
	name: "kirbytag",
	create({ tiptap, extensions }) {
		return extensions.kirbytag.extend({
			addNodeView: () => tiptap.vue3.VueNodeViewRenderer(MyPill),
		});
	},
});
```

A pill is a `kirbytag` node with the tag in `attrs.text`. When two plugins change the same extension, the second gets the first one's version in `extensions`.

To show other tags as pills, add them to the `tags` option and override the `editKirbytag` command to open your own dialog for them. Keep the tags of other extensions:

```js
addOptions() {
	const parent = this.parent?.();
	return { ...parent, tags: [...(parent?.tags ?? []), "gist"] };
},
```

[`kirbytag-dialog`](extension-examples/kirbytag-dialog) builds a dialog from the attributes a tag registers in PHP. [`kirbytag-picker`](extension-examples/kirbytag-picker) builds its own.

### Options per field

Set options by extension name. The extension reads them from `this.options`:

```yaml
text:
  type: tiptap
  extensions:
    wordCount:
      max: 500
```

A `fields` map in the options becomes dialog fields like `links.fields`: Kirby resolves shorthands, translated labels and options. Field names come out lowercase.

### Commands

| Command | Does |
| --- | --- |
| `openLinkDialog()` | Edits the link tag under the cursor, or inserts one |
| `openFileDialog()` | Edits the file tag under the cursor, or inserts one |
| `editKirbytag()` | Opens the dialog of the selected file or link pill |
| `uploadFiles(files?)` | Uploads files, or opens the file picker, and inserts the tags |
