<?php
/**
 * Render template of the test blocks (and markup of their render callback):
 * the block's Hotspot Field on the image of its Linked Image Field, through
 * dotnote_render(). PHPUnit tests
 * use the `dotnote_tests_block_markup` filter to render it through
 * another entry point instead.
 *
 * @package Dotnote
 *
 * @var array $block The block being rendered.
 */

defined( 'ABSPATH' ) || exit;

$dotnote_markup = apply_filters( 'dotnote_tests_block_markup', null, $block );

?>
<div class="hotspot-test-block">
	<?php echo $dotnote_markup ?? dotnote_render( 'hotspots' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- Markup escaped by the renderer. ?>
</div>
