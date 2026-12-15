<?php
/**
 * Tests for the Linked Post's featured image: the field setting, what
 * get_field() returns and the image at the top of the Popover.
 *
 * @package Dotnote
 */

/**
 * With "Show featured image in Popover" on, a Link to a post that has a
 * featured image carries the image's attachment ID, and the Popover shows the
 * image above the Label. Visitors learn nothing about an image, or a post,
 * they could not see on the site.
 */
class HotspotFieldFeaturedImageTest extends Hotspot_Field_Test_Case {

	/**
	 * Key of the Hotspot Field the tests use, from the shared field group.
	 */
	private const FIELD = 'field_hotspot_tests_hotspots';

	/**
	 * A Hotspot without its Link.
	 *
	 * @var array<string, mixed>
	 */
	private const HOTSPOT = array(
		'x'           => 25.0,
		'y'           => 50.0,
		'label'       => 'Oak armchair',
		'description' => 'Solid oak.',
	);

	/**
	 * The test image, which the Hotspots are placed on and which is the
	 * featured image of the Linked Posts unless a test gives them another.
	 *
	 * @var int
	 */
	private int $image_id;

	/**
	 * Fields a test changed, as they were, by key.
	 *
	 * @var array<string, array>
	 */
	private array $changed_fields = array();

	/**
	 * Uploads the test image and registers a field group holding Hotspot
	 * Fields in a repeater and in a flexible content layout.
	 */
	public function set_up(): void {
		parent::set_up();

		$this->image_id = $this->create_image( 'An oak armchair' );

		$sub_fields = static fn ( string $key ): array => array(
			array(
				'key'           => "field_image_tests_{$key}_photo",
				'label'         => 'Photo',
				'name'          => 'photo',
				'type'          => 'image',
				'return_format' => 'id',
			),
			array(
				'key'                 => "field_image_tests_{$key}_hotspots",
				'label'               => 'Hotspots',
				'name'                => 'hotspots',
				'type'                => 'dotnote_hotspot',
				'linked_image_field'  => 'photo',
				'show_featured_image' => 1,
			),
		);

		acf_add_local_field_group(
			array(
				'key'      => 'group_image_tests',
				'title'    => 'Featured image tests',
				'fields'   => array(
					array(
						'key'        => 'field_image_tests_rooms',
						'label'      => 'Rooms',
						'name'       => 'rooms',
						'type'       => 'repeater',
						'sub_fields' => $sub_fields( 'room' ),
					),
					array(
						'key'     => 'field_image_tests_sections',
						'label'   => 'Sections',
						'name'    => 'sections',
						'type'    => 'flexible_content',
						'layouts' => array(
							'layout_image_tests_map' => array(
								'key'        => 'layout_image_tests_map',
								'name'       => 'map',
								'label'      => 'Map',
								'sub_fields' => $sub_fields( 'map' ),
							),
						),
					),
				),
				'location' => array(
					array(
						array(
							'param'    => 'post_type',
							'operator' => '==',
							'value'    => 'post',
						),
					),
				),
			)
		);
	}

	/**
	 * Restores the fields the test changed: they outlive a test.
	 */
	public function tear_down(): void {
		foreach ( $this->changed_fields as $key => $field ) {
			acf_get_local_store( 'fields' )->set( $key, $field );
		}
		$this->changed_fields = array();
		acf_get_store( 'fields' )->reset();

		parent::tear_down();
	}

	/**
	 * The setting is a true/false switch, off for a new field and for one
	 * saved before it existed, and it is saved with the field.
	 */
	public function test_the_setting_is_a_switch_that_is_off_by_default(): void {
		$this->assertEmpty( acf_get_valid_field( array( 'type' => 'dotnote_hotspot' ) )['show_featured_image'] );
		$this->assertEmpty( acf_get_field( self::FIELD )['show_featured_image'] );

		$field           = acf_get_valid_field( array( 'type' => 'dotnote_hotspot' ) );
		$field['prefix'] = 'acf_fields[1]';
		ob_start();
		acf_get_field_type( 'dotnote_hotspot' )->render_field_settings( $field );
		$settings = $this->parse( (string) ob_get_clean() );
		$switch   = $settings->query( '//input[@type="checkbox"][@name="acf_fields[1][show_featured_image]"]' );

		$this->assertSame( 1, $switch->length );
		$this->assertFalse( $switch->item( 0 )->hasAttribute( 'checked' ) );
		$this->assertStringContainsString( 'Show featured image in Popover', $settings->document->textContent ); // phpcs:ignore WordPress.NamingConventions.ValidVariableName.UsedPropertyNotSnakeCase -- DOM property.

		$group = acf_update_field_group(
			array(
				'key'   => 'group_image_setting_test',
				'title' => 'Featured image setting test',
			)
		);
		acf_update_field(
			array(
				'key'                 => 'field_image_setting_test',
				'label'               => 'Hotspots',
				'name'                => 'hotspots',
				'type'                => 'dotnote_hotspot',
				'parent'              => $group['ID'],
				'show_featured_image' => 1,
			)
		);
		acf_get_store( 'fields' )->reset();

		$this->assertSame( 1, (int) acf_get_field( 'field_image_setting_test' )['show_featured_image'] );
	}

	/**
	 * The Link carries `featured_image` only with the setting on and a
	 * featured image set; otherwise the Link is as it was without the
	 * setting.
	 */
	public function test_the_link_carries_the_featured_image_only_with_the_setting_on(): void {
		$with_image    = $this->linked_post( $this->image_id );
		$without_image = $this->linked_post();
		$url_link      = array(
			'type' => 'url',
			'url'  => 'https://example.org/chairs',
			'text' => 'Chairs',
		);
		$post_id       = $this->create_post( array( $this->stored_link( $with_image ), $this->stored_link( $without_image ), $url_link ) );

		$this->assertSame( array( $this->resolved_link( $with_image ), $this->resolved_link( $without_image ), $url_link ), $this->links( $post_id ) );

		$this->show_featured_images();
		$this->assertSame(
			array( $this->resolved_link( $with_image ) + array( 'featured_image' => $this->image_id ), $this->resolved_link( $without_image ), $url_link ),
			$this->links( $post_id )
		);
	}

	/**
	 * The image follows the Linked Post: a new featured image is the one
	 * given, and removing it removes the key, without saving the Hotspots.
	 */
	public function test_the_link_has_the_current_featured_image(): void {
		$target_id = $this->linked_post( $this->image_id );
		$post_id   = $this->create_post( array( $this->stored_link( $target_id ) ) );
		$this->show_featured_images();

		$other_id = $this->image_copy();
		set_post_thumbnail( $target_id, $other_id );
		$this->assertSame( $other_id, $this->links( $post_id )[0]['featured_image'] );

		delete_post_thumbnail( $target_id );
		$this->assertArrayNotHasKey( 'featured_image', $this->links( $post_id )[0] );
	}

	/**
	 * What is saved never holds the image: saving the value get_field()
	 * returns stores the Link as before.
	 */
	public function test_the_featured_image_is_never_stored(): void {
		$target_id = $this->linked_post( $this->image_id );
		$post_id   = $this->create_post( array( $this->stored_link( $target_id ) ) );
		$this->show_featured_images();

		$this->save_hotspots( $post_id, get_field( 'hotspots', $post_id ) );

		$this->assertSame( $this->stored_link( $target_id ), get_post_meta( $post_id, 'hotspots', true )[0]['link'] );
	}

	/**
	 * The Popover shows, in this order, the featured image in the `medium`
	 * size with the media library's alternative text, the Label, the
	 * Description and the link. The image loads when the Popover opens, and
	 * keeps its room meanwhile.
	 */
	public function test_the_popover_starts_with_the_image(): void {
		$target_id = $this->linked_post( $this->image_id );
		$post_id   = $this->create_post( array( $this->stored_link( $target_id ) ) );
		$this->show_featured_images();

		$popover = $this->popover( dotnote_render( 'hotspots', $post_id ) );
		$image   = $popover->firstChild; // phpcs:ignore WordPress.NamingConventions.ValidVariableName.UsedPropertyNotSnakeCase -- DOM property.
		$medium  = wp_get_attachment_image_src( $this->image_id, 'medium' );

		$this->assertSame( array( 'img', 'p', 'p', 'a' ), array_map( static fn ( DOMElement $child ): string => $child->tagName, $this->children( $popover ) ) ); // phpcs:ignore WordPress.NamingConventions.ValidVariableName.UsedPropertyNotSnakeCase -- DOM property.
		$this->assertSame( array( 'Oak armchair', 'Solid oak.', 'Go there' ), array_map( static fn ( DOMElement $child ): string => $child->textContent, array_slice( $this->children( $popover ), 1 ) ) ); // phpcs:ignore WordPress.NamingConventions.ValidVariableName.UsedPropertyNotSnakeCase -- DOM property.
		$this->assertSame( $medium[0], $image->getAttribute( 'src' ) );
		$this->assertSame( 'An oak armchair', $image->getAttribute( 'alt' ) );
		$this->assertSame( array( (string) $medium[1], (string) $medium[2] ), array( $image->getAttribute( 'width' ), $image->getAttribute( 'height' ) ) );
		$this->assertSame( 'lazy', $image->getAttribute( 'loading' ) );
		$this->assertStringStartsWith( 'auto, ', $image->getAttribute( 'sizes' ) );
		$this->assertNotSame( '', $image->getAttribute( 'srcset' ) );
		$this->assertFalse( $image->hasAttribute( 'fetchpriority' ) );
	}

	/**
	 * An image without alternative text in the media library is left to the
	 * Label that follows it: its `alt` is empty, never a title or file name.
	 */
	public function test_an_image_without_alternative_text_has_an_empty_alt(): void {
		$target_id = $this->linked_post( $this->image_copy( array( 'alt' => '' ) ) );
		$post_id   = $this->create_post( array( $this->stored_link( $target_id ) ) );
		$this->show_featured_images();

		$image = $this->popover( dotnote_render( 'hotspots', $post_id ) )->firstChild; // phpcs:ignore WordPress.NamingConventions.ValidVariableName.UsedPropertyNotSnakeCase -- DOM property.

		$this->assertSame( 'img', $image->tagName ); // phpcs:ignore WordPress.NamingConventions.ValidVariableName.UsedPropertyNotSnakeCase -- DOM property.
		$this->assertTrue( $image->hasAttribute( 'alt' ) );
		$this->assertSame( '', $image->getAttribute( 'alt' ) );
	}

	/**
	 * No image and no placeholder for a URL Link, a Linked Post without a
	 * featured image, or with the setting off: the Popover is the same as
	 * with the setting off.
	 */
	public function test_no_image_and_no_placeholder_without_one_to_show(): void {
		$links   = array(
			'a URL Link'                      => array(
				'type' => 'url',
				'url'  => 'https://example.org/chairs',
				'text' => 'Chairs',
			),
			'a post without a featured image' => $this->stored_link( $this->linked_post() ),
		);
		$post_id = $this->create_post( array_values( $links ) );
		$off     = dotnote_render( 'hotspots', $post_id );

		$this->show_featured_images();
		$on = dotnote_render( 'hotspots', $post_id );

		$this->assertSame( $this->comparable( $off ), $this->comparable( $on ) );
		$this->assertSame( 1, substr_count( $on, '<img ' ), 'Only the image the Hotspots are on.' );

		$this->show_featured_images( false );
		$post_id = $this->create_post( array( $this->stored_link( $this->linked_post( $this->image_id ) ) ) );
		$this->assertSame( 1, substr_count( dotnote_render( 'hotspots', $post_id ), '<img ' ), 'With the setting off.' );
	}

	/**
	 * A Linked Post visitors cannot see, or of a type the field does not
	 * allow, is no Link: neither its featured image nor the image's ID reach
	 * them, until it is published or allowed.
	 *
	 * @dataProvider provide_hidden_linked_posts
	 *
	 * @param string $status Status of the Linked Post; 'deleted' for none.
	 */
	public function test_a_linked_post_visitors_cannot_see_shows_no_image( string $status ): void {
		$image_id  = $this->image_copy();
		$target_id = $this->linked_post( $image_id, 'publish' === $status ? array( 'post_type' => 'page' ) : array( 'post_status' => $status ) );
		$post_id   = $this->create_post( array( $this->stored_link( $target_id ) ) );
		$this->show_featured_images();
		if ( 'publish' === $status ) {
			$this->set_field( array( 'post_types' => array( 'post' ) ) );
		}
		if ( 'deleted' === $status ) {
			wp_delete_post( $target_id, true );
		}

		$this->assertNull( $this->links( $post_id )[0] );
		// dotnote_render_hotspots() has no field, so no "Post types" setting
		// (#71): given a forged value, it may show a public page and its image.
		$this->assertNoTraceOf( $image_id, $post_id, 'publish' === $status ? null : $target_id );
	}

	/**
	 * Linked Posts visitors cannot see: one per status, one deleted, and a
	 * published page in a field that allows posts only.
	 *
	 * @return array<string, array{string}>
	 */
	public static function provide_hidden_linked_posts(): array {
		return array(
			'draft'                 => array( 'draft' ),
			'private'               => array( 'private' ),
			'trashed'               => array( 'trash' ),
			'deleted'               => array( 'deleted' ),
			'of a type not allowed' => array( 'publish' ),
		);
	}

	/**
	 * A featured image that is private, trashed or deleted, or that is no
	 * image, is left out, and so is its ID, while the Link stays. Any other
	 * image is shown, whatever the status of the post it was uploaded to, as
	 * WordPress shows it on the Linked Post's page.
	 *
	 * @dataProvider provide_featured_images
	 *
	 * @param string $image Kind of featured image.
	 * @param bool   $shown Whether visitors see it.
	 */
	public function test_only_featured_images_visitors_may_see_are_shown( string $image, bool $shown ): void {
		$args = array(
			'private image'                => array( 'post_status' => 'private' ),
			'trashed image'                => array( 'post_status' => 'trash' ),
			'not an image'                 => array(
				'file'           => 'manual.pdf',
				'post_mime_type' => 'application/pdf',
			),
			'uploaded to a published post' => array( 'post_parent' => self::factory()->post->create() ),
		);
		foreach ( array( 'draft', 'pending', 'future', 'private', 'auto-draft', 'trash' ) as $status ) {
			$parent = array( 'post_status' => $status );
			if ( 'future' === $status ) {
				$parent['post_date'] = gmdate( 'Y-m-d H:i:s', time() + WEEK_IN_SECONDS );
			}
			$args[ "uploaded to a post with status {$status}" ] = array( 'post_parent' => self::factory()->post->create( $parent ) );
		}
		$image_id  = 'deleted image' === $image ? PHP_INT_MAX : $this->image_copy( $args[ $image ] ?? array() );
		$target_id = $this->linked_post();
		update_post_meta( $target_id, '_thumbnail_id', $image_id );
		$post_id = $this->create_post( array( $this->stored_link( $target_id ) ) );
		$this->show_featured_images();

		$link = $this->links( $post_id )[0];

		$this->assertSame( $this->resolved_link( $target_id ) + ( $shown ? array( 'featured_image' => $image_id ) : array() ), $link );
		if ( $shown ) {
			$this->assertSame( 2, substr_count( dotnote_render( 'hotspots', $post_id ), '<img ' ) );
		} else {
			$this->assertNoTraceOf( $image_id, $post_id, $target_id );
		}
	}

	/**
	 * Featured images, with whether visitors see them.
	 *
	 * @return array<string, array{string, bool}>
	 */
	public static function provide_featured_images(): array {
		return array(
			'private image'                             => array( 'private image', false ),
			'trashed image'                             => array( 'trashed image', false ),
			'deleted image'                             => array( 'deleted image', false ),
			'not an image'                              => array( 'not an image', false ),
			'uploaded to a post with status draft'      => array( 'uploaded to a post with status draft', true ),
			'uploaded to a post with status pending'    => array( 'uploaded to a post with status pending', true ),
			'uploaded to a post with status future'     => array( 'uploaded to a post with status future', true ),
			'uploaded to a post with status private'    => array( 'uploaded to a post with status private', true ),
			'uploaded to a post with status auto-draft' => array( 'uploaded to a post with status auto-draft', true ),
			'uploaded to a post with status trash'      => array( 'uploaded to a post with status trash', true ),
			'uploaded to a published post'              => array( 'uploaded to a published post', true ),
			'uploaded to no post'                       => array( 'uploaded to no post', true ),
		);
	}

	/**
	 * The button's data for the `dotnote:open` event carries the same Link
	 * as get_field(), featured image included.
	 */
	public function test_the_button_carries_the_featured_image(): void {
		$target_id = $this->linked_post( $this->image_id );
		$post_id   = $this->create_post( array( $this->stored_link( $target_id ) ) );
		$this->show_featured_images();

		$data = json_decode( $this->read_attribute( dotnote_render( 'hotspots', $post_id ), '//button', 'data-hotspot' ), true );

		$this->assertSame( $this->links( $post_id )[0], $data['link'] );
		$this->assertSame( $this->image_id, $data['link']['featured_image'] );
	}

	/**
	 * Given what get_field() returns, dotnote_render_hotspots() shows the same
	 * image as dotnote_render() and the shortcode. It shows the Linked Post's
	 * featured image as it is now, never the one an ID it is given names, and
	 * none for a value as stored, which says nothing of the setting.
	 */
	public function test_every_entry_point_shows_the_same_image(): void {
		$target_id = $this->linked_post( $this->image_id );
		$post_id   = $this->create_post( array( $this->stored_link( $target_id ) ) );
		$this->show_featured_images();
		$expected = $this->comparable( dotnote_render( 'hotspots', $post_id ) );
		$value    = get_field( 'hotspots', $post_id );

		$this->assertSame( 2, substr_count( $expected, '<img ' ) );
		$this->assertSame( $expected, $this->comparable( dotnote_render_hotspots( $value, $this->image_id ) ) );
		$this->assertSame( $expected, $this->comparable( do_shortcode( sprintf( '[dotnote name="hotspots" post_id="%d"]', $post_id ) ) ) );

		$this->assertSame( 1, substr_count( dotnote_render_hotspots( get_field( 'hotspots', $post_id, false ), $this->image_id ), '<img ' ), 'Stored value.' );

		$other_id                            = $this->image_copy();
		$forged                              = $value;
		$forged[0]['link']['featured_image'] = $other_id;
		$this->assertSame( $expected, $this->comparable( dotnote_render_hotspots( $forged, $this->image_id ) ), 'Another ID.' );

		set_post_thumbnail( $target_id, $other_id );
		$this->assertShowsImage( $other_id, dotnote_render_hotspots( $value, $this->image_id ), 'A new featured image.' );

		delete_post_thumbnail( $target_id );
		$this->assertSame( 1, substr_count( dotnote_render_hotspots( $value, $this->image_id ), '<img ' ), 'No featured image any more.' );
	}

	/**
	 * Hotspot Fields in repeater rows and flexible content layouts of another
	 * post than the current one show the image, through every entry point.
	 */
	public function test_images_show_in_rows_and_layouts(): void {
		$target_id  = $this->linked_post( $this->image_id );
		$current_id = $this->create_post( array() );
		$post_id    = $this->create_post( array() );
		$this->go_to( get_permalink( $current_id ) );
		the_post();

		foreach ( array(
			'rooms'    => 'room',
			'sections' => 'map',
		) as $name => $key ) {
			$row = array(
				"field_image_tests_{$key}_photo"    => $this->image_id,
				"field_image_tests_{$key}_hotspots" => $this->hotspots( array( $this->stored_link( $target_id ) ) ),
			);
			update_field( "field_image_tests_{$name}", array( 'sections' === $name ? array( 'acf_fc_layout' => 'map' ) + $row : $row ), $post_id );

			$this->assertSame( $this->image_id, get_field( $name, $post_id )[0]['hotspots'][0]['link']['featured_image'], $name );

			$entry_points = array(
				'dotnote_render'          => static fn (): string => dotnote_render( 'hotspots' ),
				'shortcode'               => static fn (): string => do_shortcode( '[dotnote name="hotspots"]' ),
				'dotnote_render_hotspots' => fn (): string => dotnote_render_hotspots( get_sub_field( 'hotspots' ), $this->image_id ),
			);
			foreach ( $entry_points as $entry_point => $render ) {
				foreach ( $this->render_foreign_rows( $name, $post_id, $render ) as $html ) {
					$this->assertShowsImage( $this->image_id, $html, "{$entry_point} in {$name}" );
				}
			}
		}
	}

	/**
	 * Hotspot Fields in ACF blocks show the image on the page and in the
	 * block editor's preview, through every entry point, with the setting
	 * on; not with it off.
	 *
	 * @dataProvider provide_every_block_name
	 *
	 * @param string $block_name Test block.
	 */
	public function test_images_show_in_acf_blocks( string $block_name ): void {
		$key       = 'field_' . str_replace( array( 'acf/', '-' ), array( '', '_' ), $block_name ) . '_hotspots';
		$target_id = $this->linked_post( $this->image_id );
		wp_set_current_user( self::factory()->user->create( array( 'role' => 'editor' ) ) );
		$block   = $this->block_markup( $block_name, $this->image_id, array( self::HOTSPOT + array( 'link' => $this->stored_link( $target_id ) ) ) );
		$post_id = $this->create_post_with_blocks( $block );

		$this->set_field( array( 'show_featured_image' => 1 ), $key );
		$this->assertShowsImage( $this->image_id, $this->render_block_preview( $block, $post_id ), 'editor preview' );

		$this->go_to( get_permalink( $post_id ) );
		the_post();
		$content = get_the_content();

		$this->assertShowsImage( $this->image_id, $this->render_blocks( $content ), 'dotnote_render()' );
		$this->assertShowsImage( $this->image_id, $this->render_blocks( $content, static fn () => do_shortcode( '[dotnote name="hotspots"]' ) ), 'shortcode' );
		$this->assertShowsImage( $this->image_id, $this->render_blocks( $content, fn () => dotnote_render_hotspots( get_field( 'hotspots' ), $this->image_id ) ), 'dotnote_render_hotspots()' );

		$this->set_field( array( 'show_featured_image' => 0 ), $key );
		$this->assertSame( 1, substr_count( $this->render_blocks( $content ), '<img ' ), 'Setting off.' );
	}

	/**
	 * Every test block, storing its values in the block or in post meta.
	 *
	 * @return array<string, array{string}>
	 */
	public static function provide_every_block_name(): array {
		return self::block_names() + array( 'ACF block saving to post meta' => array( self::META_BLOCK ) );
	}

	/**
	 * A preview shows the image of the Linked Post being previewed.
	 */
	public function test_a_preview_shows_the_image_of_the_previewed_link(): void {
		$previewed_image = $this->image_copy();
		$previewed_id    = $this->linked_post( $previewed_image );
		$post_id         = $this->create_post( array( $this->stored_link( $this->linked_post( $this->image_id ) ) ) );
		$this->show_featured_images();

		$this->go_to_preview(
			$post_id,
			function ( int $revision_id ) use ( $previewed_id ): void {
				update_metadata( 'post', $revision_id, 'hotspots', $this->hotspots( array( $this->stored_link( $previewed_id ) ) ) );
			}
		);

		$this->assertSame( $previewed_image, get_field( 'hotspots', $post_id )[0]['link']['featured_image'] );
		$this->assertShowsImage( $previewed_image, dotnote_render( 'hotspots' ), 'dotnote_render()' );
		$this->assertShowsImage( $previewed_image, do_shortcode( '[dotnote name="hotspots"]' ), 'shortcode' );
	}

	/**
	 * Featured images cost as many queries for 30 Linked Posts as for one,
	 * and 3 more than with the setting off, though each image was uploaded to
	 * a post that is not loaded.
	 */
	public function test_more_featured_images_need_no_more_queries(): void {
		$this->set_permalink_structure( '/%category%/%postname%/' );
		$queries = array();

		foreach ( array( 1, 10, 30 ) as $count ) {
			$links = array();
			for ( $i = 0; $i < $count; $i++ ) {
				$links[] = $this->stored_link( $this->linked_post( $this->image_copy( array( 'post_parent' => self::factory()->post->create( array( 'post_status' => 'draft' ) ) ) ) ) );
			}
			$post_id = $this->create_post( $links );

			foreach ( array(
				'off' => false,
				'on'  => true,
			) as $setting => $on ) {
				$this->show_featured_images( $on );
				acf_get_store( 'values' )->reset();
				wp_cache_flush();
				$before = get_num_queries();
				$html   = dotnote_render( 'hotspots', $post_id );

				$queries[ $setting ][ $count ] = get_num_queries() - $before;
				$this->assertSame( 1 + ( $on ? $count : 0 ), substr_count( $html, '<img ' ) );
			}
		}

		$this->assertSame( $queries['on'][1], $queries['on'][10] );
		$this->assertSame( $queries['on'][1], $queries['on'][30] );
		$this->assertLessThanOrEqual( 3, $queries['on'][30] - $queries['off'][30] );
	}

	/**
	 * Asserts that markup holds one Hotspot whose Popover starts with an
	 * image, told apart from others by its alternative text.
	 *
	 * @param int    $image_id Attachment ID of the image.
	 * @param string $html     Markup.
	 * @param string $context  Where the markup was rendered.
	 */
	private function assertShowsImage( int $image_id, string $html, string $context ): void { // phpcs:ignore WordPress.NamingConventions.ValidFunctionName.MethodNameInvalid -- PHPUnit naming.
		$image = $this->popover( $html )->firstChild; // phpcs:ignore WordPress.NamingConventions.ValidVariableName.UsedPropertyNotSnakeCase -- DOM property.

		$this->assertInstanceOf( DOMElement::class, $image, $context );
		$this->assertSame( 'img', $image->tagName, $context ); // phpcs:ignore WordPress.NamingConventions.ValidVariableName.UsedPropertyNotSnakeCase -- DOM property.
		$this->assertSame( get_post_meta( $image_id, '_wp_attachment_image_alt', true ), $image->getAttribute( 'alt' ), $context );
	}

	/**
	 * Asserts that nothing a post renders tells visitors about an image: no
	 * image beside the one the Hotspots are on, and not its ID. Neither does
	 * dotnote_render_hotspots() given a value forged to name the image.
	 *
	 * @param int      $image_id  Attachment ID of the image.
	 * @param int      $post_id   Post with the Hotspots.
	 * @param int|null $target_id Linked Post of its first Hotspot, for the
	 *                            forged value; null to skip that.
	 */
	private function assertNoTraceOf( int $image_id, int $post_id, ?int $target_id ): void { // phpcs:ignore WordPress.NamingConventions.ValidFunctionName.MethodNameInvalid -- PHPUnit naming.
		acf_get_store( 'values' )->reset();
		$html  = dotnote_render( 'hotspots', $post_id );
		$value = get_field( 'hotspots', $post_id );

		$this->assertSame( 1, substr_count( $html, '<img ' ) );
		$this->assertStringNotContainsString( 'featured_image', $html );
		$this->assertStringNotContainsString( 'featured_image', (string) wp_json_encode( $value ) );

		if ( null === $target_id ) {
			return;
		}

		$value[0]['link'] = $this->resolved_link( $target_id ) + array( 'featured_image' => $image_id );
		$forged           = dotnote_render_hotspots( $value, $this->image_id );

		$this->assertSame( 1, substr_count( $forged, '<img ' ), 'Forged value.' );
		$this->assertStringNotContainsString( 'featured_image', $forged, 'Forged value.' );
	}

	/**
	 * Turns "Show featured image in Popover" on or off for the shared field.
	 *
	 * @param bool $on Whether to show featured images.
	 */
	private function show_featured_images( bool $on = true ): void {
		$this->set_field( array( 'show_featured_image' => $on ? 1 : 0 ) );
	}

	/**
	 * Changes the settings of a field, as the next request reads them.
	 *
	 * @param array  $settings Settings to change.
	 * @param string $key      Field key.
	 */
	private function set_field( array $settings, string $key = self::FIELD ): void {
		$field = acf_get_local_store( 'fields' )->get( $key );
		$this->assertIsArray( $field );
		$this->changed_fields += array( $key => $field );

		acf_get_local_store( 'fields' )->set( $key, $settings + $field );
		acf_get_store( 'fields' )->reset();
		acf_get_store( 'values' )->reset();
	}

	/**
	 * A copy of the test image in the media library: another attachment for
	 * the same file, so tests need not upload one per image. Deleting it
	 * with WordPress would delete the file.
	 *
	 * @param array $args Attachment fields, and `alt` for its alternative
	 *                    text; by default "Copy <ID>".
	 * @return int Attachment ID.
	 */
	private function image_copy( array $args = array() ): int {
		$attachment_id = self::factory()->attachment->create_object(
			array_diff_key( $args, array( 'alt' => true ) ) + array(
				'file'           => (string) get_post_meta( $this->image_id, '_wp_attached_file', true ),
				'post_mime_type' => 'image/jpeg',
				'post_parent'    => 0,
			)
		);
		wp_update_attachment_metadata( $attachment_id, wp_get_attachment_metadata( $this->image_id ) );
		update_post_meta( $attachment_id, '_wp_attachment_image_alt', $args['alt'] ?? "Copy {$attachment_id}" );

		return $attachment_id;
	}

	/**
	 * Creates a post to link to.
	 *
	 * @param int|null $image_id Its featured image; null for none.
	 * @param array    $args     Other post fields.
	 * @return int Post ID.
	 */
	private function linked_post( ?int $image_id = null, array $args = array() ): int {
		$post_id = self::factory()->post->create( $args );
		if ( null !== $image_id ) {
			set_post_thumbnail( $post_id, $image_id );
		}

		return $post_id;
	}

	/**
	 * A Link to a post as the field stores it.
	 *
	 * @param int $post_id Linked Post.
	 * @return array<string, mixed>
	 */
	private function stored_link( int $post_id ): array {
		return array(
			'type'    => 'post',
			'post_id' => $post_id,
			'text'    => 'Go there',
		);
	}

	/**
	 * A Link to a post as get_field() returns it with the setting off.
	 *
	 * @param int $post_id Linked Post.
	 * @return array<string, mixed>
	 */
	private function resolved_link( int $post_id ): array {
		return array(
			'type'    => 'post',
			'url'     => get_permalink( $post_id ),
			'text'    => 'Go there',
			'post_id' => $post_id,
		);
	}

	/**
	 * One Hotspot per Link, slashed as ACF expects a list.
	 *
	 * @param array $links Links.
	 * @return array
	 */
	private function hotspots( array $links ): array {
		return wp_slash( array_map( static fn ( array $link ): array => self::HOTSPOT + array( 'link' => $link ), $links ) );
	}

	/**
	 * Creates a published post with the test image and one Hotspot per Link.
	 *
	 * @param array $links Links, as stored.
	 * @return int Post ID.
	 */
	private function create_post( array $links ): int {
		$post_id = self::factory()->post->create();
		update_field( 'field_hotspot_tests_photo', $this->image_id, $post_id );
		$this->save_hotspots( $post_id, $this->hotspots( $links ) );

		return $post_id;
	}

	/**
	 * The Links of a post's Hotspots as the next request reads them.
	 *
	 * @param int $post_id Post ID.
	 * @return array
	 */
	private function links( int $post_id ): array {
		acf_get_store( 'values' )->reset();

		return array_column( (array) get_field( 'hotspots', $post_id ), 'link' );
	}

	/**
	 * The first Popover in some markup.
	 *
	 * @param string $html Markup.
	 */
	private function popover( string $html ): DOMElement {
		$popover = $this->parse( $html )->query( '//*[@popover]' )->item( 0 );
		$this->assertInstanceOf( DOMElement::class, $popover );

		return $popover;
	}

	/**
	 * The elements in an element.
	 *
	 * @param DOMElement $element Element.
	 * @return list<DOMElement>
	 */
	private function children( DOMElement $element ): array {
		return array_values( array_filter( iterator_to_array( $element->childNodes ), static fn ( DOMNode $node ): bool => $node instanceof DOMElement ) ); // phpcs:ignore WordPress.NamingConventions.ValidVariableName.UsedPropertyNotSnakeCase -- DOM property.
	}

	/**
	 * Markup without what differs per render: the Popover IDs and the loading
	 * hints WordPress varies per image on a page.
	 *
	 * @param string $html Markup.
	 */
	private function comparable( string $html ): string {
		return (string) preg_replace( array( '/dotnote-\d+-/', '/ (?:loading|fetchpriority|decoding|sizes)="[^"]*"/' ), array( 'dotnote-N-', '' ), $html );
	}

	/**
	 * Parses rendered markup.
	 *
	 * @param string $html Markup.
	 */
	private function parse( string $html ): DOMXPath {
		$document = new DOMDocument();
		libxml_use_internal_errors( true );
		$document->loadHTML( '<?xml encoding="utf-8"?><body>' . $html . '</body>' );
		libxml_clear_errors();

		return new DOMXPath( $document );
	}
}
