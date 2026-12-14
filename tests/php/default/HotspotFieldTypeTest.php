<?php
/**
 * Tests for registering the Hotspot Field type with ACF.
 *
 * @package Dotnote
 */

/**
 * The Hotspot Field type as a site builder sees it through ACF.
 */
class HotspotFieldTypeTest extends WP_UnitTestCase {

	/**
	 * A site builder can pick "Hotspot" as a field type.
	 */
	public function test_hotspot_field_type_is_available_in_acf(): void {
		$field_type = acf_get_field_type( 'dotnote_hotspot' );

		$this->assertInstanceOf( acf_field::class, $field_type );
		$this->assertSame( 'Hotspot', $field_type->label );
	}

	/**
	 * The Linked Image Field name set in the field settings is saved.
	 */
	public function test_linked_image_field_setting_is_saved_with_the_field(): void {
		$field_group = acf_update_field_group(
			array(
				'key'   => 'group_hotspot_test',
				'title' => 'Hotspot test',
			)
		);

		acf_update_field(
			array(
				'key'                => 'field_hotspot_test',
				'label'              => 'Hotspots',
				'name'               => 'hotspots',
				'type'               => 'dotnote_hotspot',
				'parent'             => $field_group['ID'],
				'linked_image_field' => 'photo',
			)
		);

		acf_get_store( 'fields' )->reset();
		$field = acf_get_field( 'field_hotspot_test' );

		$this->assertSame( 'dotnote_hotspot', $field['type'] );
		$this->assertSame( 'photo', $field['linked_image_field'] );
	}

	/**
	 * The "Post types" setting offers the public post types in the REST API,
	 * never attachments, and is empty unless chosen.
	 */
	public function test_the_post_types_setting_offers_public_rest_types_only(): void {
		$types = array(
			'type_test_product' => array( true, true ),
			'type_test_no_rest' => array( true, false ),
			'type_test_private' => array( false, true ),
		);
		foreach ( $types as $name => list( $is_public, $show_in_rest ) ) {
			register_post_type(
				$name,
				array(
					'public'       => $is_public,
					'show_in_rest' => $show_in_rest,
					// The same name as a page's.
					'labels'       => array( 'singular_name' => 'Page' ),
				)
			);
		}

		$options = $this->post_type_options( acf_get_valid_field( array( 'type' => 'dotnote_hotspot' ) ) );
		array_map( 'unregister_post_type', array_keys( $types ) );

		$this->assertSame(
			array(
				'post'              => array( 'Post', false ),
				'page'              => array( 'Page (page)', false ),
				'type_test_product' => array( 'Page (type_test_product)', false ),
			),
			$options
		);
	}

	/**
	 * A chosen type that is gone stays chosen, marked as not available, when
	 * the field group is opened and saved: dropping it could empty the
	 * setting, which allows every type.
	 */
	public function test_a_chosen_post_type_that_is_gone_survives_saving_the_field(): void {
		$field_group = acf_update_field_group(
			array(
				'key'   => 'group_hotspot_types_test',
				'title' => 'Hotspot post types test',
			)
		);
		$field       = array(
			'key'                => 'field_hotspot_types_test',
			'label'              => 'Hotspots',
			'name'               => 'hotspots',
			'type'               => 'dotnote_hotspot',
			'parent'             => $field_group['ID'],
			'linked_image_field' => 'photo',
			'post_types'         => array( 'gone_type' ),
		);
		acf_update_field( $field );

		acf_get_store( 'fields' )->reset();
		$saved   = acf_get_field( 'field_hotspot_types_test' );
		$options = $this->post_type_options( $saved );
		$this->assertSame( array( 'gone_type (not available)', true ), $options['gone_type'] );

		// The browser submits the options that are selected.
		$saved['post_types'] = array_keys( array_filter( $options, static fn ( array $option ): bool => $option[1] ) );
		acf_update_field( wp_slash( $saved ) );

		acf_get_store( 'fields' )->reset();
		$this->assertSame( array( 'gone_type' ), acf_get_field( 'field_hotspot_types_test' )['post_types'] );
	}

	/**
	 * A type whose name is all digits, which PHP turns into an integer as an
	 * array key, is offered and stays chosen like any other, also when it is
	 * gone.
	 */
	public function test_the_post_types_setting_offers_a_type_with_an_all_digit_name(): void {
		$field   = static fn ( array $post_types ): array => acf_get_valid_field(
			array(
				'type'       => 'dotnote_hotspot',
				'post_types' => $post_types,
			)
		);
		register_post_type(
			'2024',
			array(
				'public'       => true,
				'show_in_rest' => true,
				'labels'       => array( 'singular_name' => 'Edition' ),
			)
		);
		$offered = $this->post_type_options( $field( array() ) );
		$chosen  = $this->post_type_options( $field( array( '2024' ) ) );
		unregister_post_type( '2024' );

		$this->assertSame( array( 'Edition', false ), $offered['2024'] );
		$this->assertSame( array( 'Edition', true ), $chosen['2024'] );
		$this->assertCount( 3, $chosen );

		foreach ( array( '2024', 2024 ) as $name ) {
			$gone = $this->post_type_options( $field( array( $name ) ) );
			$this->assertSame( array( '2024 (not available)', true ), $gone['2024'] );
			$this->assertCount( 3, $gone );
		}
	}

	/**
	 * The options of the "Post types" setting in the field group editor.
	 *
	 * @param array $field Hotspot Field.
	 * @return array<string, array{string, bool}> Label and whether it is
	 *                                            selected, by post type.
	 */
	private function post_type_options( array $field ): array {
		$field['prefix'] = 'acf_fields[1]';
		ob_start();
		acf_get_field_type( 'dotnote_hotspot' )->render_field_settings( $field );
		$document = new DOMDocument();
		libxml_use_internal_errors( true );
		$document->loadHTML( '<?xml encoding="utf-8"?><body>' . ob_get_clean() . '</body>' );
		libxml_clear_errors();

		$options = array();
		foreach ( ( new DOMXPath( $document ) )->query( '//select[@multiple and @name="acf_fields[1][post_types][]"]/option' ) as $option ) {
			$options[ $option->getAttribute( 'value' ) ] = array( trim( $option->textContent ), $option->hasAttribute( 'selected' ) ); // phpcs:ignore WordPress.NamingConventions.ValidVariableName.UsedPropertyNotSnakeCase -- DOM property.
		}

		return $options;
	}

	/**
	 * The shortcode, the PHP functions and the field type name carry the
	 * dotnote prefix (ADR 0002); the pre-rename names are gone.
	 */
	public function test_public_api_uses_the_dotnote_prefix_only(): void {
		$this->assertTrue( shortcode_exists( 'dotnote' ) );
		$this->assertTrue( function_exists( 'dotnote_render' ) );
		$this->assertTrue( function_exists( 'dotnote_render_hotspots' ) );

		$this->assertFalse( shortcode_exists( 'hotspot_field' ) );
		$this->assertFalse( function_exists( 'hotspot_field_render' ) );
		$this->assertFalse( function_exists( 'hotspot_field_render_hotspots' ) );
		$this->assertNull( acf_get_field_type( 'hotspot' ) );
	}
}
