<?php

declare(strict_types=1);

namespace Medienbaecker\Tiptap;

class TiptapParsedownExtra extends \ParsedownExtra implements ParsedownTree
{
	use ParsedownTreeTrait;

	private function visible($Block)
	{
		return $Block === null ? null : ['element' => ['name' => 'source']] + array_diff_key($Block, ['hidden' => true]);
	}

	protected function blockAbbreviation($Line)
	{
		$Block = parent::blockAbbreviation($Line);
		unset($this->DefinitionData['Abbreviation']);
		return $this->open($this->visible($Block), $Line);
	}

	protected function blockFootnote($Line) { return $this->open($this->visible(parent::blockFootnote($Line)), $Line); }
	protected function blockFootnoteContinue($Line, $Block) { return $this->add(parent::blockFootnoteContinue($Line, $Block), $Line, $Block); }

	protected function inlineFootnoteMarker($Excerpt)
	{
		$Inline = parent::inlineFootnoteMarker($Excerpt);
		return $Inline === null ? null : $this->asSource($Inline, $Excerpt);
	}

	protected function blockDefinitionList($Line, $Block)
	{
		$New = parent::blockDefinitionList($Line, $Block);
		if (is_array($New) === false) {
			return $New;
		}
		$New['_src'] = [...$Block['_src'], ...array_fill(0, $Block['interrupted'] ?? 0, ''), $Line['body']];
		return $this->carry($New);
	}

	protected function blockDefinitionListContinue($Line, array $Block) { return $this->add(parent::blockDefinitionListContinue($Line, $Block), $Line, $Block); }
}
