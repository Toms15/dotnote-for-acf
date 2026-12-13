<?php
/**
 * Tests for a Hotspot's Link: what is stored, what get_field() returns and
 * the link in the Popover.
 *
 * @package Dotnote
 */

/**
 * A Hotspot can link to a URL. The Link is saved with the Hotspot, read with
 * get_field() and rendered at the end of the Popover, wherever the Hotspot
 * Field is used.
 */
class HotspotFieldLinkTest extends Hotspot_Field_Test_Case {

	/**
	 * The Link of linked_hotspots()' Hotspot: quotes, a backslash, and
	 * characters that need escaping.
	 *
	 * @var array<string, string>
	 */
	private const LINK = array(
		'type' => 'url',
		'url'  => 'https://example.org/chairs?color=red&size=l#top',
		'text' => 'See the "Oak" \\ chair a < b',
	);

	/**
	 * A Hotspot without a Link, as 1.0 stored it.
	 *
	 * @var array<string, mixed>
	 */
	private const UNLINKED = array(
		'x'           => 12.5,
		'y'           => 40.0,
		'label'       => 'Tom & "Jerry"',
		'description' => "A brass lamp.\nSecond line.",
	);

	/**
	 * The test image.
	 *
	 * @var int
	 */
	private int $image_id;

	/**
	 * Uploads the test image and registers a field group holding Hotspot
	 * Fields in a repeater and in a flexible content layout.
	 */
	public function set_up(): void {
		parent::set_up();

		$this->image_id = $this->create_image( 'A living room' );

		$sub_fields = static fn ( string $key ): array => array(
			array(
				'key'           => "field_link_tests_{$key}_photo",
				'label'         => 'Photo',
				'name'          => 'photo',
				'type'          => 'image',
				'return_format' => 'id',
			),
			array(
				'key'                => "field_link_tests_{$key}_hotspots",
				'label'              => 'Hotspots',
				'name'               => 'hotspots',
				'type'               => 'dotnote_hotspot',
				'linked_image_field' => 'photo',
			),
		);

		acf_add_local_field_group(
			array(
				'key'      => 'group_link_tests',
				'title'    => 'Link tests',
				'fields'   => array(
					array(
						'key'        => 'field_link_tests_rooms',
						'label'      => 'Rooms',
						'name'       => 'rooms',
						'type'       => 'repeater',
						'sub_fields' => $sub_fields( 'room' ),
					),
					array(
						'key'     => 'field_link_tests_sections',
						'label'   => 'Sections',
						'name'    => 'sections',
						'type'    => 'flexible_content',
						'layouts' => array(
							'layout_link_tests_map' => array(
								'key'        => 'layout_link_tests_map',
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
	 * A Link to a URL comes back from get_field() with its type, URL and Link
	 * Text, next to the Hotspot's other keys; a Hotspot without one has null.
	 */
	public function test_a_link_round_trips_and_is_null_without_one(): void {
		$post_id = $this->create_post( wp_slash( wp_json_encode( array( self::UNLINKED + array( 'link' => self::LINK ), self::UNLINKED ) ) ) );

		$this->assertSame(
			array( self::UNLINKED + array( 'link' => self::LINK ), self::UNLINKED + array( 'link' => null ) ),
			get_field( 'hotspots', $post_id )
		);
	}

	/**
	 * Hotspots stored by 1.0, which know no Link, need no migration.
	 */
	public function test_hotspots_stored_by_1_0_have_no_link(): void {
		$post_id = $this->create_post( array() );
		update_post_meta( $post_id, 'hotspots', wp_slash( array( self::UNLINKED ) ) );

		$this->assertSame( array( self::UNLINKED + array( 'link' => null ) ), get_field( 'hotspots', $post_id ) );
	}

	/**
	 * The destinations an editor can link to are kept as typed.
	 *
	 * @dataProvider provide_accepted_urls
	 *
	 * @param string $url      Address.
	 * @param string $expected URL that get_field() returns.
	 */
	public function test_accepted_destinations_are_kept( string $url, string $expected ): void {
		$submitted = array(
			'type' => 'url',
			'url'  => $url,
			'text' => 'Go',
		);
		$link      = array( 'url' => $expected ) + $submitted;
		$post_id   = $this->create_post( wp_slash( array( self::UNLINKED + array( 'link' => $submitted ) ) ) );

		// Already normalized once when saving; normalizing it again when
		// reading changes nothing.
		$this->assertEquals( $link, get_post_meta( $post_id, 'hotspots', true )[0]['link'], 'Stored.' );
		$this->assertEquals( $link, get_field( 'hotspots', $post_id )[0]['link'], 'Read.' );
	}

	/**
	 * Addresses with an accepted scheme, and site paths.
	 *
	 * @return array<string, array{string, string}>
	 */
	public static function provide_accepted_urls(): array {
		$same = static fn ( string $url ): array => array( $url, $url );

		return array(
			'https'               => $same( 'https://example.org/a/?b=c&d=e#f' ),
			'http'                => $same( 'http://example.org' ),
			'uppercase scheme'    => array( 'HTTPS://example.org/', 'https://example.org/' ),
			'host with a port'    => $same( 'http://localhost:8888/page' ),
			'mailto'              => $same( 'mailto:shop@example.org?subject=Chair' ),
			'tel'                 => $same( 'tel:+390612345678' ),
			'site path'           => $same( '/chairs/oak/?size=l#top' ),
			'site root'           => $same( '/' ),
			'path with a colon'   => $same( '/wiki/Help:Contents' ),
			'non-ASCII path'      => $same( '/città/' ),
			'percent-encoding'    => $same( 'https://example.org/a%20b%2Fc' ),
			'surrounding spaces'  => array( "  https://example.org/a \n", 'https://example.org/a' ),
			// Browsers would read "/\" as "//", which is another site.
			'backslash'           => array( '/\\example.org', '/example.org' ),
			'encoded ampersands'  => array( '/?a=1&amp;b=2&#038;c=3&amp;amp;d=4', '/?a=1&b=2&c=3&d=4' ),
			'split entity'        => array( '/?a=1&am"p;b=2', '/?a=1&b=2' ),
			'space in the middle' => array( 'tel:+39 06 123', 'tel:+39%2006%20123' ),
			'percent in a query'  => $same( '/?q=AT%26amp%3BT&r=%2F%2Fa' ),
			// Browsers decode character references in a link's address.
			'encoded backslash'   => array( '/&#92;evil.example', '/evil.example' ),
			'encoded letters'     => array( '/citt&#224;/&#x12f;/&#X1F600;', '/città/į/😀' ),
			'encoded hex &'       => array( '/?a=1&#x26;b=2', '/?a=1&b=2' ),
			'not a character'     => $same( '/&#99999999999999999999999;&#xffffffffffffffffffff;' ),
			'bracket before an &' => array( 'https://a<]&amp;#38;tel:x.y\\', 'https://a%5D&tel:x.y' ),
		);
	}

	/**
	 * Anything that is not an accepted destination leaves the Hotspot without
	 * a Link; the Hotspot itself stays.
	 *
	 * @dataProvider provide_dropped_links
	 *
	 * @param mixed $link Submitted Link.
	 */
	public function test_other_links_are_dropped_and_the_hotspot_stays( $link ): void {
		$post_id = $this->create_post( array( self::UNLINKED + array( 'link' => $link ) ) );

		$this->assertSame( array( self::UNLINKED + array( 'link' => null ) ), get_field( 'hotspots', $post_id ) );
		// Dropped when saving, not only when reading.
		$this->assertStringNotContainsString( 'Go there', (string) wp_json_encode( get_post_meta( $post_id, 'hotspots', true ) ) );
	}

	/**
	 * Links that are half-done, malformed or point somewhere not allowed.
	 *
	 * @return array<string, array{mixed}>
	 */
	public static function provide_dropped_links(): array {
		$urls = array(
			'empty address'                 => '',
			'blank address'                 => "  \n",
			'javascript'                    => 'javascript:alert(1)',
			'mixed-case javascript'         => ' JaVaScRiPt:alert(1)',
			'javascript split by a newline' => "java\nscript:alert(1)",
			'javascript after a control'    => "\x01javascript:alert(1)",
			'javascript with an entity'     => 'javascript&#58;alert(1)',
			'data'                          => 'data:text/html,<script>alert(1)</script>',
			'vbscript'                      => 'vbscript:msgbox(1)',
			'ftp'                           => 'ftp://example.org/file',
			'another host without a scheme' => '//evil.example',
			'backslash in a double slash'   => '/\\/evil.example',
			'host after a tab'              => "/\t/evil.example",
			'encoded slash'                 => '/&#47;evil.example',
			'hex-encoded slash'             => '/&#x2f;evil.example',
			'slash encoded twice'           => '/&amp;#47;evil.example',
			'encoded slash in two parts'    => '/&#4"7;evil.example',
			'host after an encoded tab'     => '/&#9;/evil.example',
			'host after an encoded return'  => '/&#13;/evil.example',
			'no scheme'                     => 'example.org/page',
			'relative path'                 => 'page/about',
			'fragment'                      => '#top',
			'https without a host'          => 'https://',
			'https with only a path'        => 'https:///page',
			'mailto without an address'     => 'mailto:',
			'tel without a number'          => 'tel: ',
			'invalid UTF-8'                 => "https://example.org/\xC3\x28",
			'array'                         => array( 'https://example.org' ),
			'number'                        => 42,
		);

		$cases = array(
			'text'             => array( 'https://example.org' ),
			'empty list'       => array( array() ),
			'None'             => array(
				array(
					'type' => '',
					'url'  => 'https://example.org',
					'text' => 'Go there',
				),
			),
			'no type'          => array(
				array(
					'url'  => 'https://example.org',
					'text' => 'Go there',
				),
			),
			'type is an array' => array(
				array(
					'type' => array( 'url' ),
					'url'  => 'https://example.org',
					'text' => 'Go there',
				),
			),
			'no address'       => array(
				array(
					'type' => 'url',
					'text' => 'Go there',
				),
			),
		);

		foreach ( $urls as $name => $url ) {
			$cases[ "URL: {$name}" ] = array(
				array(
					'type' => 'url',
					'url'  => $url,
					'text' => 'Go there',
				),
			);
		}

		return $cases;
	}

	/**
	 * Another plugin's `clean_url` filter that changes the address every time
	 * costs the Hotspot its Link, not the request.
	 */
	public function test_an_address_that_never_settles_is_dropped(): void {
		add_filter( 'clean_url', static fn ( string $url ): string => $url . 'x' );

		$this->assertNull( $this->saved_link( self::LINK ) );
	}

	/**
	 * A Link of type URL keeps only what belongs to a URL.
	 */
	public function test_a_url_link_keeps_no_other_destination(): void {
		$this->assertSame(
			self::LINK,
			$this->saved_link(
				self::LINK + array(
					'post_id' => 12,
					'color'   => 'red',
				)
			)
		);
	}

	/**
	 * Link Text is plain text on one line, and optional.
	 */
	public function test_link_text_is_plain_optional_text(): void {
		$texts = array(
			'<strong>Read</strong> <script>alert(1)</script>it' => 'Read it',
			" Two\r\nlines " => 'Two lines',
			'0'              => '0',
			''               => '',
		);

		foreach ( $texts as $text => $expected ) {
			$this->assertSame(
				$expected,
				$this->saved_link(
					array(
						'type' => 'url',
						'url'  => '/a',
						'text' => (string) $text,
					)
				)['text']
			);
		}

		foreach ( array( array(), array( 'text' => array( 'x' ) ), array( 'text' => null ) ) as $extra ) {
			$this->assertSame(
				'',
				$this->saved_link(
					array(
						'type' => 'url',
						'url'  => '/a',
					) + $extra
				)['text']
			);
		}
	}

	/**
	 * A half-done Link raises no validation error.
	 */
	public function test_a_half_done_link_passes_validation(): void {
		$hotspot = self::UNLINKED + array(
			'link' => array(
				'type' => 'url',
				'url'  => '',
				'text' => 'Go there',
			),
		);
		$value   = wp_slash( wp_json_encode( array( $hotspot ) ) );

		acf_reset_validation_errors();
		$this->assertTrue( (bool) acf_validate_value( $value, get_field_object( 'field_hotspot_tests_hotspots' ), 'acf[field_hotspot_tests_hotspots]' ) );
		$this->assertFalse( acf_get_validation_errors() );
	}

	/**
	 * What get_field() returns can be saved again and gives the same Hotspots.
	 */
	public function test_the_value_get_field_returns_can_be_saved_again(): void {
		$value = get_field( 'hotspots', $this->create_post( $this->linked_hotspots() ) );

		$this->assertSame( $value, get_field( 'hotspots', $this->create_post( wp_slash( $value ) ) ), 'As a list.' );
		$this->assertSame( $value, get_field( 'hotspots', $this->create_post( wp_json_encode( $value ) ) ), 'As JSON.' );
	}

	/**
	 * The Popover ends with an ordinary link showing the Link Text, after the
	 * Label and the Description.
	 */
	public function test_the_popover_ends_with_the_link(): void {
		$html    = dotnote_render_hotspots( array( self::UNLINKED + array( 'link' => self::LINK ) ), $this->image_id );
		$xpath   = $this->parse( $html );
		$popover = $xpath->query( '//*[@popover]' )->item( 0 );
		$link    = $xpath->query( './*[last()]', $popover )->item( 0 );

		$this->assertSame( 'a', $link->nodeName ); // phpcs:ignore WordPress.NamingConventions.ValidVariableName.UsedPropertyNotSnakeCase -- DOM property.
		$this->assertSame( self::LINK['url'], $link->getAttribute( 'href' ) );
		$this->assertSame( self::LINK['text'], $link->textContent ); // phpcs:ignore WordPress.NamingConventions.ValidVariableName.UsedPropertyNotSnakeCase -- DOM property.
		$this->assertFalse( $link->hasAttribute( 'target' ) );
		$this->assertFalse( $link->hasAttribute( 'aria-describedby' ), 'The Link Text speaks for itself.' );
		$this->assertSame( 3, $xpath->query( './*', $popover )->length, 'Label, Description and link.' );
		$this->assertStringContainsString( 'href="https://example.org/chairs?color=red&#038;size=l#top"', $html, 'The URL is escaped.' );
		$this->assertStringContainsString( 'chair a &lt; b</a>', $html, 'The Link Text is escaped.' );
	}

	/**
	 * Every accepted scheme reaches the page.
	 */
	public function test_every_accepted_scheme_is_rendered(): void {
		foreach ( array( 'http://example.org/', 'mailto:shop@example.org', 'tel:+390612345678', '/chairs/' ) as $url ) {
			$link = array(
				'type' => 'url',
				'url'  => $url,
				'text' => 'Go',
			);
			$html = dotnote_render_hotspots( array( self::UNLINKED + array( 'link' => $link ) ), $this->image_id );

			$this->assertSame( $url, $this->parse( $html )->query( '//a' )->item( 0 )->getAttribute( 'href' ) );
		}
	}

	/**
	 * Without a Link Text the link reads a translatable "Read more", described
	 * by its own Popover's Label, however many times it is rendered.
	 */
	public function test_a_link_without_text_reads_read_more_and_is_described_by_the_label(): void {
		$link     = array( 'text' => '' ) + self::LINK;
		$hotspots = array( self::UNLINKED + array( 'link' => $link ), array( 'label' => '' ) + self::UNLINKED + array( 'link' => $link ) );
		$xpath    = $this->parse( dotnote_render_hotspots( $hotspots, $this->image_id ) . dotnote_render_hotspots( $hotspots, $this->image_id ) );
		$links    = $xpath->query( '//a' );
		$names    = array();

		foreach ( $links as $element ) {
			$this->assertSame( 'Read more', $element->textContent ); // phpcs:ignore WordPress.NamingConventions.ValidVariableName.UsedPropertyNotSnakeCase -- DOM property.

			$labels = $xpath->query( sprintf( '//*[@id="%s"]', $element->getAttribute( 'aria-describedby' ) ) );
			$this->assertSame( 1, $labels->length, 'The description exists once.' );
			$this->assertTrue( $labels->item( 0 )->parentNode->isSameNode( $element->parentNode ), 'It is in the same Popover.' ); // phpcs:ignore WordPress.NamingConventions.ValidVariableName.UsedPropertyNotSnakeCase -- DOM property.
			$names[] = $labels->item( 0 )->textContent; // phpcs:ignore WordPress.NamingConventions.ValidVariableName.UsedPropertyNotSnakeCase -- DOM property.
		}

		$this->assertSame( array( 'Tom & "Jerry"', 'Hotspot 2', 'Tom & "Jerry"', 'Hotspot 2' ), $names );

		$translate = static fn ( $translation, $text ) => 'Read more' === $text ? 'Leggi tutto' : $translation;
		add_filter( 'gettext_dotnote-for-acf', $translate, 10, 2 );
		$html      = dotnote_render_hotspots( $hotspots, $this->image_id );
		remove_filter( 'gettext_dotnote-for-acf', $translate );
		$this->assertStringContainsString( '>Leggi tutto</a>', $html );
	}

	/**
	 * A Hotspot without a Link renders exactly the markup of 1.0, whether its
	 * Link is missing, null or dropped.
	 */
	public function test_a_hotspot_without_a_link_renders_as_in_1_0(): void {
		// phpcs:disable WordPress.Arrays.ArrayDeclarationSpacing -- One value per line.
		$values = array(
			'stored by 1.0' => self::UNLINKED,
			'null'          => self::UNLINKED + array( 'link' => null ),
			'half-done'     => self::UNLINKED + array( 'link' => array( 'type' => 'url', 'url' => '', 'text' => 'Go' ) ),
		);
		// phpcs:enable

		foreach ( $values as $name => $hotspot ) {
			$html = dotnote_render_hotspots( array( $hotspot ), $this->image_id );
			$this->assertSame( 1, preg_match( '/popovertarget="([^"]+)"/', $html, $matches ) );

			$this->assertSame(
				'<div class="dotnote">' . $this->image_of( $html )
				. '<button type="button" class="dotnote__hotspot" style="left: 12.5%; top: 40%;" popovertarget="ID" data-hotspot="{&quot;x&quot;:12.5,&quot;y&quot;:40,&quot;label&quot;:&quot;Tom &amp; \&quot;Jerry\&quot;&quot;,&quot;description&quot;:&quot;A brass lamp.\nSecond line.&quot;}"><span class="dotnote__label">Tom &amp; &quot;Jerry&quot;</span></button>'
				. '<div class="dotnote__popover" id="ID" popover="auto"><p class="dotnote__popover-label">Tom &amp; &quot;Jerry&quot;</p><p class="dotnote__popover-description">A brass lamp.<br>' . "\n" . 'Second line.</p></div></div>',
				str_replace( $matches[1], 'ID', $html ),
				$name
			);
		}
	}

	/**
	 * The button of a Hotspot with a Link carries the Link get_field() gives,
	 * for the `dotnote:open` event.
	 */
	public function test_the_button_carries_the_link(): void {
		$post_id = $this->create_post( $this->linked_hotspots() );
		$button  = $this->parse( dotnote_render( 'hotspots', $post_id ) )->query( '//button' )->item( 0 );

		$this->assertSame( get_field( 'hotspots', $post_id )[0]['link'], json_decode( $button->getAttribute( 'data-hotspot' ), true )['link'] );
	}

	/**
	 * Every way of rendering a field gives the same links.
	 */
	public function test_every_entry_point_renders_the_same(): void {
		$post_id  = $this->create_post( $this->linked_hotspots() );
		$expected = $this->comparable( dotnote_render( 'hotspots', $post_id ) );

		$this->assertStringContainsString( '</a>', $expected );
		$this->assertSame( $expected, $this->comparable( dotnote_render_hotspots( get_field( 'hotspots', $post_id ), $this->image_id ) ) );
		$this->assertSame( $expected, $this->comparable( do_shortcode( sprintf( '[dotnote name="hotspots" post_id="%d"]', $post_id ) ) ) );
	}

	/**
	 * Hotspots in repeater rows and flexible content layouts of another post
	 * than the current one keep their Links.
	 */
	public function test_links_work_in_rows_and_layouts(): void {
		$current_id = $this->create_post( array( self::UNLINKED ) );
		$post_id    = $this->create_post( array( self::UNLINKED ) );
		$this->go_to( get_permalink( $current_id ) );
		the_post();

		update_field(
			'field_link_tests_rooms',
			array(
				array(
					'field_link_tests_room_photo'    => $this->image_id,
					'field_link_tests_room_hotspots' => $this->linked_hotspots(),
				),
			),
			$post_id
		);
		update_field(
			'field_link_tests_sections',
			array(
				array(
					'acf_fc_layout'                 => 'map',
					'field_link_tests_map_photo'    => $this->image_id,
					'field_link_tests_map_hotspots' => $this->linked_hotspots(),
				),
			),
			$post_id
		);

		foreach ( array( 'rooms', 'sections' ) as $name ) {
			$this->assertSame( self::LINK, get_field( $name, $post_id )[0]['hotspots'][0]['link'], $name );

			$entry_points = array(
				'dotnote_render'          => static fn (): string => dotnote_render( 'hotspots' ),
				'shortcode'               => static fn (): string => do_shortcode( '[dotnote name="hotspots"]' ),
				'dotnote_render_hotspots' => fn (): string => dotnote_render_hotspots( get_sub_field( 'hotspots' ), $this->image_id ),
			);
			foreach ( $entry_points as $entry_point => $render ) {
				foreach ( $this->render_foreign_rows( $name, $post_id, $render ) as $html ) {
					$this->assertRendersLink( self::LINK, $html, "{$entry_point} in {$name}" );
				}
			}
		}
	}

	/**
	 * Hotspots in an ACF block keep their Links on the page and in the block
	 * editor's preview, through every entry point.
	 *
	 * @dataProvider provide_every_block
	 *
	 * @param string $block_name Test block.
	 */
	public function test_links_work_in_acf_blocks( string $block_name ): void {
		wp_set_current_user( self::factory()->user->create( array( 'role' => 'editor' ) ) );
		$block   = $this->block_markup( $block_name, $this->image_id, array( self::UNLINKED + array( 'link' => self::LINK ) ) );
		$post_id = $this->create_post_with_blocks( $block );

		$this->assertRendersLink( self::LINK, $this->render_block_preview( $block, $post_id ), 'editor preview' );

		$this->go_to( get_permalink( $post_id ) );
		the_post();
		$content = get_the_content();

		$this->assertRendersLink( self::LINK, $this->render_blocks( $content ), 'dotnote_render()' );
		$this->assertRendersLink( self::LINK, $this->render_blocks( $content, static fn () => do_shortcode( '[dotnote name="hotspots"]' ) ), 'shortcode' );
		$this->assertRendersLink( self::LINK, $this->render_blocks( $content, fn () => dotnote_render_hotspots( get_field( 'hotspots' ), $this->image_id ) ), 'dotnote_render_hotspots()' );
	}

	/**
	 * Every test block, storing its values in the block or in post meta.
	 *
	 * @return array<string, array{string}>
	 */
	public static function provide_every_block(): array {
		return self::block_names() + array( 'ACF block saving to post meta' => array( self::META_BLOCK ) );
	}

	/**
	 * A block saving to post meta stores the Link on the post, and drops a
	 * disallowed one there too.
	 */
	public function test_a_block_saving_to_post_meta_stores_the_link_on_the_post(): void {
		// As an author: WordPress filters the HTML of what they save, which
		// encodes the URL's ampersand in the block.
		wp_set_current_user( self::factory()->user->create( array( 'role' => 'author' ) ) );
		$link    = array( 'text' => 'Chairs' ) + self::LINK;
		$dropped = array( 'url' => 'javascript:alert("Go there")' ) + self::LINK;
		$post_id = $this->create_post_with_blocks(
			$this->block_markup( self::META_BLOCK, $this->image_id, array( self::UNLINKED + array( 'link' => $link ), self::UNLINKED + array( 'link' => $dropped ) ) )
		);

		$this->assertEquals( array( $link, null ), array_column( (array) get_field( 'hotspots', $post_id ), 'link' ) );
		$this->assertStringNotContainsString( 'javascript', (string) wp_json_encode( get_post_meta( $post_id, 'hotspots', true ) ) );
	}

	/**
	 * A preview shows the Link being previewed, not the one of the published
	 * post.
	 */
	public function test_a_preview_shows_the_previewed_link(): void {
		$previewed = array(
			'type' => 'url',
			'url'  => '/previewed',
			'text' => 'Previewed',
		);
		$post_id   = $this->create_post( $this->linked_hotspots() );

		$this->go_to_preview(
			$post_id,
			static function ( int $revision_id ) use ( $previewed ): void {
				update_metadata( 'post', $revision_id, 'hotspots', wp_slash( array( self::UNLINKED + array( 'link' => $previewed ) ) ) );
			}
		);

		$this->assertSame( $previewed, get_field( 'hotspots', $post_id )[0]['link'] );
		$this->assertRendersLink( $previewed, dotnote_render( 'hotspots' ), 'dotnote_render()' );
		$this->assertRendersLink( $previewed, do_shortcode( '[dotnote name="hotspots"]' ), 'shortcode' );
	}

	/**
	 * Restoring a revision brings back the Link it had.
	 */
	public function test_restoring_a_revision_restores_the_link(): void {
		$post_id     = $this->create_post( $this->linked_hotspots() );
		$revision_id = _wp_put_post_revision( get_post( $post_id ) );
		$this->assertIsInt( $revision_id );
		acf_copy_postmeta( $post_id, $revision_id );

		$this->save_hotspots( $post_id, array( self::UNLINKED ) );
		$this->assertNull( get_field( 'hotspots', $post_id )[0]['link'] );

		wp_restore_post_revision( $revision_id );
		// The next request reads the restored values, not this one's cache.
		acf_get_store( 'values' )->reset();

		$this->assertSame( self::LINK, get_field( 'hotspots', $post_id )[0]['link'] );
	}

	/**
	 * One Hotspot with a Link, slashed as ACF expects a list with backslashes.
	 *
	 * @return array<int, array<string, mixed>>
	 */
	private function linked_hotspots(): array {
		return wp_slash( array( self::UNLINKED + array( 'link' => self::LINK ) ) );
	}

	/**
	 * Creates a published post with the test image and Hotspots.
	 *
	 * @param mixed $hotspots Value to save.
	 * @return int Post ID.
	 */
	private function create_post( $hotspots ): int {
		$post_id = self::factory()->post->create();
		update_field( 'field_hotspot_tests_photo', $this->image_id, $post_id );
		$this->save_hotspots( $post_id, $hotspots );

		return $post_id;
	}

	/**
	 * The Link get_field() returns after saving one.
	 *
	 * @param mixed $link Link to save.
	 * @return array<string, mixed>|null
	 */
	private function saved_link( $link ): ?array {
		return get_field( 'hotspots', $this->create_post( wp_slash( array( self::UNLINKED + array( 'link' => $link ) ) ) ) )[0]['link'];
	}

	/**
	 * Asserts that markup holds one Hotspot, whose Popover ends with a Link.
	 *
	 * @param array<string, string> $link    Link.
	 * @param string                $html    Markup.
	 * @param string                $context Where the markup was rendered.
	 */
	private function assertRendersLink( array $link, string $html, string $context ): void { // phpcs:ignore WordPress.NamingConventions.ValidFunctionName.MethodNameInvalid -- PHPUnit naming.
		$links = $this->parse( $html )->query( '//*[@popover]/a[last()]' );

		$this->assertSame( 1, $links->length, $context );
		$this->assertSame( $link['url'], $links->item( 0 )->getAttribute( 'href' ), $context );
		$this->assertSame( $link['text'], $links->item( 0 )->textContent, $context ); // phpcs:ignore WordPress.NamingConventions.ValidVariableName.UsedPropertyNotSnakeCase -- DOM property.
	}

	/**
	 * The `<img>` in rendered markup.
	 *
	 * @param string $html Markup.
	 */
	private function image_of( string $html ): string {
		$this->assertSame( 1, preg_match( '/<img [^>]*>/', $html, $matches ) );

		return $matches[0];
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
