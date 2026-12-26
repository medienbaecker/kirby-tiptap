<?php
/** @var string $content */
/** @var array|null $attrs */
$start = (int)($attrs['start'] ?? 1);
?>
<ol<?= $start !== 1 ? ' start="' . $start . '"' : '' ?>>
<?= $content ?>
</ol>
