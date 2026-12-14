<?php
/**
 * Plugin Name: Hotspot Field test blocks
 * Description: Test environment only: registers ACF blocks holding a Hotspot Field, for the PHPUnit and Playwright suites of Dotnote for ACF.
 * Version:     1.0.0
 * License:     GPLv2 or later
 *
 * @package Dotnote
 */

defined( 'ABSPATH' ) || exit;

/**
 * Test blocks, by name, with their block.json folder (null for a block
 * registered with acf_register_block_type()): one per ACF block version, as
 * sites built with older ACF releases use version 2 and newer ones version 3;
 * one that stores its values in the post's meta (`usePostMeta`) instead of
 * the block; and two that render through a callback instead of a template,
 * one per way of registering it. Each holds an image field `photo` and a
 * Hotspot Field `hotspots` linked to it, and renders the Hotspot Field with
 * dotnote_render().
 */
const DOTNOTE_TEST_BLOCKS = array(
	'acf/hotspot-test-v2'           => 'hotspot-v2',
	'acf/hotspot-test-v3'           => 'hotspot-v3',
	'acf/hotspot-test-meta'         => 'hotspot-meta',
	'acf/hotspot-test-callback'     => 'hotspot-callback',
	'acf/hotspot-test-php-callback' => null,
);

/**
 * Render callback of the test blocks that render through a callback: the
 * same markup as the render template, which ACF does not render then.
 *
 * @param array $block The block being rendered.
 */
function dotnote_test_block_render( array $block ): void { // phpcs:ignore Generic.CodeAnalysis.UnusedFunctionParameter.Found -- Read by the template.
	require __DIR__ . '/blocks/render.php';
}

/**
 * Lets a test choose a block's "Post types": the option
 * `dotnote_tests_post_types` holds them by field key.
 */
add_filter(
	'acf/load_field/type=dotnote_hotspot',
	static function ( array $field ): array {
		$post_types = (array) get_option( 'dotnote_tests_post_types', array() );

		return isset( $post_types[ $field['key'] ] ) ? array( 'post_types' => $post_types[ $field['key'] ] ) + $field : $field;
	}
);

/**
 * Lets a test use a post type whose name is all digits: registered while the
 * option `dotnote_tests_numeric_type` is set.
 */
add_action(
	'init',
	static function (): void {
		if ( get_option( 'dotnote_tests_numeric_type' ) ) {
			register_post_type(
				'2024',
				array(
					'public'       => true,
					'show_in_rest' => true,
					'labels'       => array( 'singular_name' => 'Edition' ),
				)
			);
		}
	}
);

add_action(
	'init',
	static function (): void {
		if ( ! function_exists( 'acf_add_local_field_group' ) ) {
			return;
		}

		foreach ( array_filter( DOTNOTE_TEST_BLOCKS ) as $dotnote_folder ) {
			register_block_type( __DIR__ . '/blocks/' . $dotnote_folder );
		}
	}
);

add_action(
	'acf/init',
	static function (): void {
		if ( ! function_exists( 'acf_register_block_type' ) ) {
			return;
		}

		acf_register_block_type(
			array(
				'name'              => 'hotspot-test-php-callback',
				'title'             => 'Hotspot test block (ACF block registered in PHP, rendering through a callback)',
				'category'          => 'media',
				'icon'              => 'location',
				'mode'              => 'preview',
				'acf_block_version' => 3,
				'api_version'       => 3,
				'render_callback'   => 'dotnote_test_block_render',
			)
		);
	}
);

add_action(
	'acf/include_fields',
	static function (): void {
		foreach ( array_keys( DOTNOTE_TEST_BLOCKS ) as $dotnote_block ) {
			$dotnote_slug = str_replace( array( 'acf/', '-' ), array( '', '_' ), $dotnote_block );

			acf_add_local_field_group(
				array(
					'key'      => "group_{$dotnote_slug}",
					'title'    => "Hotspot test block ({$dotnote_block})",
					'fields'   => array(
						array(
							'key'           => "field_{$dotnote_slug}_photo",
							'label'         => 'Block photo',
							'name'          => 'photo',
							'type'          => 'image',
							'return_format' => 'id',
						),
						array(
							'key'                => "field_{$dotnote_slug}_hotspots",
							'label'              => 'Block hotspots',
							'name'               => 'hotspots',
							'type'               => 'dotnote_hotspot',
							'linked_image_field' => 'photo',
						),
					),
					'location' => array(
						array(
							array(
								'param'    => 'block',
								'operator' => '==',
								'value'    => $dotnote_block,
							),
						),
					),
				)
			);
		}
	}
);
