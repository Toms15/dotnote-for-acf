<?php
/**
 * Tests for a Hotspot's Link: what is stored, what get_field() returns and
 * the link in the Popover.
 *
 * @package Dotnote
 */

/**
 * A Hotspot can link to a post or to a URL. The Link is saved with the
 * Hotspot, read with get_field() and rendered at the end of the Popover,
 * wherever the Hotspot Field is used. A Linked Post visitors cannot see
 * leaves no trace there.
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
	 * Fields set_post_types() changed, as they were, by key.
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
	 * Restores the fields and unregisters the post types the test changed or
	 * registered: both outlive a test.
	 */
	public function tear_down(): void {
		foreach ( $this->changed_fields as $key => $field ) {
			acf_get_local_store( 'fields' )->set( $key, $field );
		}
		$this->changed_fields = array();
		acf_get_store( 'fields' )->reset();

		foreach ( get_post_types() as $post_type ) {
			if ( str_starts_with( $post_type, 'link_test_' ) || '2024' === $post_type ) {
				unregister_post_type( $post_type );
			}
		}

		parent::tear_down();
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
	 *
	 * @dataProvider provide_link_types
	 *
	 * @param string $type Type of the Link.
	 */
	public function test_the_button_carries_the_link( string $type ): void {
		$post_id = $this->create_post( $this->linked_hotspots( $this->link_of_type( $type ) ) );
		$button  = $this->parse( dotnote_render( 'hotspots', $post_id ) )->query( '//button' )->item( 0 );

		$this->assertSame( get_field( 'hotspots', $post_id )[0]['link'], json_decode( $button->getAttribute( 'data-hotspot' ), true )['link'] );
	}

	/**
	 * A Link to a post comes back with the post's ID and current permalink;
	 * only what the editor chose is stored.
	 */
	public function test_a_post_link_has_the_posts_current_permalink(): void {
		$this->set_permalink_structure( '/%postname%/' );
		$target_id = self::factory()->post->create(
			array(
				'post_type' => 'page',
				'post_name' => 'oak-armchair',
			)
		);
		$post_id   = $this->create_post( wp_slash( wp_json_encode( array( self::UNLINKED + array( 'link' => self::post_link( $target_id ) ) ) ) ) );
		$expected  = array(
			'type'    => 'post',
			'url'     => home_url( '/oak-armchair/' ),
			'text'    => 'Go there',
			'post_id' => $target_id,
		);

		$this->assertEquals( self::post_link( $target_id ), get_post_meta( $post_id, 'hotspots', true )[0]['link'], 'Stored.' );
		$this->assertSame( $expected, $this->next_request_link( $post_id ) );

		wp_update_post(
			array(
				'ID'        => $target_id,
				'post_name' => 'walnut-armchair',
			)
		);
		$expected['url'] = home_url( '/walnut-armchair/' );
		$this->assertSame( $expected, $this->next_request_link( $post_id ) );
		$this->assertRendersLink( $expected, dotnote_render( 'hotspots', $post_id ), 'New slug.' );
	}

	/**
	 * A Linked Post visitors cannot see leaves the Hotspot without a Link, and
	 * no trace of the post in the markup; once published, the Link is there
	 * without saving the Hotspot again.
	 *
	 * @dataProvider provide_hidden_statuses
	 *
	 * @param array<string, string> $hidden Post fields that hide the Linked Post.
	 */
	public function test_a_linked_post_visitors_cannot_see_is_no_link_until_published( array $hidden ): void {
		$target_id = self::factory()->post->create( array( 'post_title' => 'Secret armchair' ) );
		$link      = self::post_link( $target_id );
		$post_id   = $this->create_post( $this->linked_hotspots( $link ) );
		$resolved  = $this->next_request_link( $post_id );
		$this->assertSame( $target_id, $resolved['post_id'] );

		wp_update_post( array( 'ID' => $target_id ) + $hidden );
		// Even for someone who can see the post: the page may be cached.
		wp_set_current_user( self::factory()->user->create( array( 'role' => 'administrator' ) ) );

		$this->assertNull( $this->next_request_link( $post_id ) );
		$this->assertEquals( $link, get_post_meta( $post_id, 'hotspots', true )[0]['link'], 'Still stored.' );

		$unlinked = $this->comparable( dotnote_render_hotspots( array( self::UNLINKED ), $this->image_id ) );
		$markup   = array(
			'dotnote_render()'          => dotnote_render( 'hotspots', $post_id ),
			'shortcode'                 => do_shortcode( sprintf( '[dotnote name="hotspots" post_id="%d"]', $post_id ) ),
			'dotnote_render_hotspots()' => dotnote_render_hotspots( get_field( 'hotspots', $post_id ), $this->image_id ),
			'stored value'              => dotnote_render_hotspots( get_field( 'hotspots', $post_id, false ), $this->image_id ),
			'value from before'         => dotnote_render_hotspots( array( self::UNLINKED + array( 'link' => $resolved ) ), $this->image_id ),
		);
		foreach ( $markup as $entry_point => $html ) {
			$this->assertSame( $unlinked, $this->comparable( $html ), "{$entry_point}: as without a Link, data for the event included." );
		}

		wp_update_post(
			array(
				'ID'            => $target_id,
				'post_status'   => 'publish',
				'post_date'     => '2020-01-01 00:00:00',
				'post_date_gmt' => '2020-01-01 00:00:00',
				'edit_date'     => true,
			)
		);
		$this->assertSame( $target_id, $this->next_request_link( $post_id )['post_id'] );
		$this->assertRendersLink( array( 'url' => get_permalink( $target_id ) ) + $link, dotnote_render( 'hotspots', $post_id ), 'Published.' );
	}

	/**
	 * Statuses that hide a post from visitors.
	 *
	 * @return array<string, array{array<string, string>}>
	 */
	public static function provide_hidden_statuses(): array {
		return array(
			'draft'     => array( array( 'post_status' => 'draft' ) ),
			'pending'   => array( array( 'post_status' => 'pending' ) ),
			'private'   => array( array( 'post_status' => 'private' ) ),
			'trashed'   => array( array( 'post_status' => 'trash' ) ),
			'scheduled' => array(
				array(
					'post_status'   => 'future',
					'post_date'     => '2099-01-01 00:00:00',
					'post_date_gmt' => '2099-01-01 00:00:00',
				),
			),
		);
	}

	/**
	 * A deleted Linked Post leaves the Hotspot without a Link.
	 */
	public function test_a_deleted_linked_post_is_no_link(): void {
		$target_id = self::factory()->post->create();
		$post_id   = $this->create_post( $this->linked_hotspots( self::post_link( $target_id ) ) );
		$this->assertNotNull( $this->next_request_link( $post_id ) );

		wp_delete_post( $target_id, true );

		$this->assertNull( $this->next_request_link( $post_id ) );
		$this->assertStringNotContainsString( '<a ', dotnote_render( 'hotspots', $post_id ) );
	}

	/**
	 * Only posts of public types in the REST API can be linked, attachments
	 * excluded, whatever a request submits; one already stored is no Link.
	 *
	 * @dataProvider provide_unlinkable_types
	 *
	 * @param string              $post_type Post type.
	 * @param array<string, bool> $args      Arguments to register it with; none when it exists.
	 */
	public function test_posts_of_other_types_cannot_be_linked( string $post_type, array $args ): void {
		if ( $args ) {
			register_post_type( $post_type, $args );
		}
		$target_id = 'attachment' === $post_type ? $this->image_id : self::factory()->post->create( array( 'post_type' => $post_type ) );
		$post_id   = $this->create_post( $this->linked_hotspots( self::post_link( $target_id ) ) );

		$this->assertNull( get_post_meta( $post_id, 'hotspots', true )[0]['link'], 'Not stored.' );

		update_post_meta( $post_id, 'hotspots', $this->linked_hotspots( self::post_link( $target_id ) ) );
		$this->assertNull( $this->next_request_link( $post_id ) );
		$this->assertStringNotContainsString( '<a ', dotnote_render( 'hotspots', $post_id ) );
	}

	/**
	 * Post types that cannot be linked.
	 *
	 * @return array<string, array{string, array<string, bool>}>
	 */
	public static function provide_unlinkable_types(): array {
		return array(
			'attachment'           => array( 'attachment', array() ),
			'not public'           => array( 'wp_block', array() ),
			'not in the REST API'  => array(
				'link_test_no_rest',
				array(
					'public'       => true,
					'show_in_rest' => false,
				),
			),
			'without public pages' => array(
				'link_test_no_page',
				array(
					'public'             => true,
					'publicly_queryable' => false,
					'show_in_rest'       => true,
				),
			),
		);
	}

	/**
	 * The editor learns that a Linked Post it can show is of a type that can
	 * no longer be linked, as saving drops its Link.
	 */
	public function test_the_editor_tells_which_posts_can_no_longer_be_linked(): void {
		register_post_type(
			'link_test_changed',
			array(
				'public'       => true,
				'show_in_rest' => true,
			)
		);
		$hotspots = array();
		foreach ( array( 'post', 'link_test_changed' ) as $post_type ) {
			$hotspots[] = self::UNLINKED + array( 'link' => self::post_link( self::factory()->post->create( array( 'post_type' => $post_type ) ) ) );
		}
		$post_id = $this->create_post( wp_slash( $hotspots ) );
		$this->assertSame( array( true, true ), array_column( $this->editor_posts( $post_id ), 'linkable' ) );

		get_post_type_object( 'link_test_changed' )->show_in_rest = false;
		$this->assertSame( array( true, false ), array_column( $this->editor_posts( $post_id ), 'linkable' ) );
	}

	/**
	 * A Link whose post is of a type not registered now, as when its plugin is
	 * off for a while, is no Link to visitors but survives saving.
	 */
	public function test_a_link_survives_saving_while_its_post_type_is_not_registered(): void {
		$args = array(
			'public'       => true,
			'show_in_rest' => true,
		);
		register_post_type( 'link_test_plugin', $args );
		$target_id = self::factory()->post->create( array( 'post_type' => 'link_test_plugin' ) );
		unregister_post_type( 'link_test_plugin' );

		$post_id = $this->create_post( $this->linked_hotspots( self::post_link( $target_id ) ) );
		$this->assertNull( $this->next_request_link( $post_id ) );

		register_post_type( 'link_test_plugin', $args );
		$this->assertSame( $target_id, $this->next_request_link( $post_id )['post_id'] );
	}

	/**
	 * Linked Posts are fetched together: more of them need no more queries,
	 * neither on a page nor in the editor.
	 */
	public function test_more_linked_posts_need_no_more_queries(): void {
		$this->set_permalink_structure( '/%category%/%postname%/' );
		wp_set_current_user( self::factory()->user->create( array( 'role' => 'editor' ) ) );
		$queries = array();

		foreach ( array( 2, 10 ) as $count ) {
			$hotspots = array();
			foreach ( self::factory()->post->create_many( $count ) as $target_id ) {
				$hotspots[] = self::UNLINKED + array( 'link' => self::post_link( $target_id ) );
			}
			$post_id = $this->create_post( wp_slash( $hotspots ) );

			foreach ( array(
				'page'   => fn (): string => dotnote_render( 'hotspots', $post_id ),
				'editor' => fn (): string => $this->field_html( $post_id ),
			) as $where => $render ) {
				acf_get_store( 'values' )->reset();
				wp_cache_flush();
				$before = get_num_queries();
				$html   = $render();

				$queries[ $where ][ $count ] = get_num_queries() - $before;
				$this->assertSame( $count, 'page' === $where ? substr_count( $html, '</a>' ) : count( $this->editor_posts( $post_id ) ) );
			}
		}

		$this->assertSame( $queries['page'][2], $queries['page'][10], 'On a page.' );
		$this->assertSame( $queries['editor'][2], $queries['editor'][10], 'In the editor.' );
	}

	/**
	 * WordPress does not remember that a post is missing, so each look at a
	 * deleted one is a query: one read looks once, also when several Hotspots
	 * link to it, on a page and in the editor.
	 */
	public function test_a_deleted_linked_post_costs_at_most_one_query(): void {
		$this->set_permalink_structure( '/%category%/%postname%/' );
		wp_set_current_user( self::factory()->user->create( array( 'role' => 'editor' ) ) );
		$queries = array();

		foreach ( array( 1, 11 ) as $count ) {
			$hotspots = array();
			foreach ( self::factory()->post->create_many( $count ) as $target_id ) {
				$hotspot = self::UNLINKED + array( 'link' => self::post_link( $target_id ) );
				array_push( $hotspots, $hotspot, $hotspot );
			}
			$post_id = $this->create_post( wp_slash( $hotspots ) );
			foreach ( $hotspots as $hotspot ) {
				wp_delete_post( $hotspot['link']['post_id'], true );
			}

			foreach ( array(
				'page'   => fn (): string => dotnote_render( 'hotspots', $post_id ),
				'editor' => fn (): string => $this->field_html( $post_id ),
			) as $where => $render ) {
				acf_get_store( 'values' )->reset();
				wp_cache_flush();
				$before = get_num_queries();
				$html   = $render();

				$queries[ $where ][ $count ] = get_num_queries() - $before;
				$this->assertStringContainsString( 'Jerry', $html );
			}
		}

		foreach ( $queries as $where => $counts ) {
			$this->assertLessThanOrEqual( 10, $counts[11] - $counts[1], "Queries of 10 more deleted posts: $where." );
		}
	}

	/**
	 * A custom post type that is public and in the REST API can be linked.
	 */
	public function test_posts_of_a_custom_type_can_be_linked(): void {
		register_post_type(
			'link_test_product',
			array(
				'public'       => true,
				'show_in_rest' => true,
			)
		);
		$target_id = self::factory()->post->create( array( 'post_type' => 'link_test_product' ) );

		$this->assertSame( get_permalink( $target_id ), $this->saved_link( self::post_link( $target_id ) )['url'] );
	}

	/**
	 * With "Post types" chosen, a Link to a post of another type is no Link,
	 * for get_field() and on the page, also when a request submits such a post
	 * directly. The Link stays stored, through a save in the editor too, so
	 * that allowing the type again brings it back.
	 */
	public function test_a_linked_post_of_a_type_the_field_does_not_allow_is_no_link_until_allowed(): void {
		$page     = $this->link_of_type( 'post' );
		$post     = self::post_link( self::factory()->post->create() );
		$hotspots = array( self::UNLINKED + array( 'link' => $page ), self::UNLINKED + array( 'link' => $post ) );

		$this->set_post_types( array( 'post' ) );
		$post_id = $this->create_post( wp_slash( wp_json_encode( $hotspots ) ) );

		$this->assertNull( $this->next_request_link( $post_id ) );
		$this->assertSame( $post['post_id'], get_field( 'hotspots', $post_id )[1]['link']['post_id'] );

		$only_post = $this->comparable( dotnote_render_hotspots( array( self::UNLINKED, $hotspots[1] ), $this->image_id ) );
		foreach ( array(
			'dotnote_render()'          => dotnote_render( 'hotspots', $post_id ),
			'shortcode'                 => do_shortcode( sprintf( '[dotnote name="hotspots" post_id="%d"]', $post_id ) ),
			'dotnote_render_hotspots()' => dotnote_render_hotspots( get_field( 'hotspots', $post_id ), $this->image_id ),
		) as $entry_point => $html ) {
			$this->assertSame( $only_post, $this->comparable( $html ), "{$entry_point}: as without a Link, data for the event included." );
		}

		// Opened and saved in the editor, as the browser submits it.
		$value = $this->parse( $this->field_html( $post_id ) )->query( '//input[@type="hidden"]' )->item( 0 )->getAttribute( 'value' );
		$this->save_hotspots( $post_id, wp_slash( $value ) );
		$this->assertNull( $this->next_request_link( $post_id ) );

		$this->set_post_types( array( 'post', 'page' ) );
		$this->assertSame( $page, $this->next_request_link( $post_id ) );
		$html = dotnote_render( 'hotspots', $post_id );
		$this->assertSame( 2, substr_count( $html, '<a ' ), 'Allowed again.' );
		$this->assertStringContainsString( esc_url( $page['url'] ), $html );
	}

	/**
	 * Without "Post types" chosen, every type that can be linked is allowed:
	 * also for a field saved before the setting existed, whose settings do not
	 * mention it.
	 *
	 * @dataProvider provide_empty_post_types
	 *
	 * @param mixed $setting The field's setting.
	 */
	public function test_an_empty_post_types_setting_allows_every_type( $setting ): void {
		$page    = $this->link_of_type( 'post' );
		$post_id = $this->create_post( $this->linked_hotspots( $page ) );

		$this->set_post_types( $setting );

		$this->assertSame( $page, $this->next_request_link( $post_id ) );
		$this->assertEqualsCanonicalizing( array( 'post', 'page' ), $this->editor_post_types( $post_id ) );
	}

	/**
	 * What an empty setting may be: as left out, as ACF's form submits it, and
	 * as PHP or JSON may hold it.
	 *
	 * @return array<string, array{mixed}>
	 */
	public static function provide_empty_post_types(): array {
		return array(
			'missing'      => array( null ),
			'empty list'   => array( array() ),
			'empty string' => array( '' ),
			'blank item'   => array( array( '' ) ),
		);
	}

	/**
	 * A chosen type that is gone, as when its plugin is off, allows nothing
	 * rather than every type; when it is back, so are the Links.
	 */
	public function test_a_chosen_type_that_is_not_registered_does_not_allow_every_type(): void {
		$args = array(
			'public'       => true,
			'show_in_rest' => true,
		);
		register_post_type( 'link_test_plugin', $args );
		$this->set_post_types( array( 'link_test_plugin' ) );
		$product = self::post_link( self::factory()->post->create( array( 'post_type' => 'link_test_plugin' ) ) );
		$page    = $this->link_of_type( 'post' );
		$post_id = $this->create_post( wp_slash( array( self::UNLINKED + array( 'link' => $product ), self::UNLINKED + array( 'link' => $page ) ) ) );

		unregister_post_type( 'link_test_plugin' );
		acf_get_store( 'values' )->reset();
		$this->assertSame( array( null, null ), array_column( get_field( 'hotspots', $post_id ), 'link' ) );
		$this->assertSame( array(), $this->editor_post_types( $post_id ), 'Nothing to search.' );

		$value = $this->parse( $this->field_html( $post_id ) )->query( '//input[@type="hidden"]' )->item( 0 )->getAttribute( 'value' );
		$this->save_hotspots( $post_id, wp_slash( $value ) );

		register_post_type( 'link_test_plugin', $args );
		$this->assertSame( $product['post_id'], $this->next_request_link( $post_id )['post_id'] );
		$this->assertSame( array( 'link_test_plugin' ), $this->editor_post_types( $post_id ) );
	}

	/**
	 * A type whose name is all digits, which PHP turns into an integer as an
	 * array key, is linked like any other: in the field's value, on the page
	 * and in the editor, which gets its name as text.
	 *
	 * @dataProvider provide_settings_allowing_a_numeric_type
	 *
	 * @param mixed    $setting The field's setting.
	 * @param string[] $allowed Types it allows.
	 */
	public function test_a_post_type_with_an_all_digit_name_can_be_linked( $setting, array $allowed ): void {
		register_post_type(
			'2024',
			array(
				'public'       => true,
				'show_in_rest' => true,
			)
		);
		wp_set_current_user( self::factory()->user->create( array( 'role' => 'editor' ) ) );
		$this->set_post_types( $setting );
		$target_id = self::factory()->post->create( array( 'post_type' => '2024' ) );
		$link      = array( 'url' => get_permalink( $target_id ) ) + self::post_link( $target_id );
		$post_id   = $this->create_post( $this->linked_hotspots( $link ) );

		$this->assertEqualsCanonicalizing( $link, $this->next_request_link( $post_id ) );
		$this->assertRendersLink( $link, dotnote_render( 'hotspots', $post_id ), 'dotnote_render()' );

		$types = $this->editor_post_types( $post_id );
		sort( $types, SORT_STRING );
		$this->assertSame( $allowed, $types );
		$described = json_decode( $this->read_attribute( $this->field_html( $post_id ), '//*[@data-linked-posts]', 'data-linked-posts' ), true );
		$this->assertSame( '2024', $described[ $target_id ]['post_type'] );
		$this->assertTrue( $described[ $target_id ]['linkable'] );

		$this->set_post_types( array( 'page' ) );
		$this->assertNull( $this->next_request_link( $post_id ), 'Not allowed.' );
	}

	/**
	 * Settings that allow the type `2024`, which JSON may hold as a number.
	 *
	 * @return array<string, array{mixed, list<string>}>
	 */
	public static function provide_settings_allowing_a_numeric_type(): array {
		return array(
			'empty'            => array( array(), array( '2024', 'page', 'post' ) ),
			'chosen'           => array( array( '2024' ), array( '2024' ) ),
			'chosen, a number' => array( array( 2024, 'page' ), array( '2024', 'page' ) ),
		);
	}

	/**
	 * The setting cannot allow what can never be linked.
	 */
	public function test_the_post_types_setting_cannot_allow_attachments(): void {
		$post_id = $this->create_post( array() );
		$this->set_post_types( array( 'attachment', 'page' ) );
		update_post_meta( $post_id, 'hotspots', $this->linked_hotspots( self::post_link( $this->image_id ) ) );

		$this->assertNull( $this->next_request_link( $post_id ) );
		$this->assertSame( array( 'page' ), $this->editor_post_types( $post_id ) );
	}

	/**
	 * Each Hotspot Field follows its own "Post types", in repeater rows and
	 * flexible content layouts of another post than the current one too.
	 */
	public function test_post_types_apply_in_rows_and_layouts(): void {
		$link       = $this->link_of_type( 'post' );
		$current_id = $this->create_post( array( self::UNLINKED ) );
		$post_id    = $this->create_post( $this->linked_hotspots( $link ) );
		$this->go_to( get_permalink( $current_id ) );
		the_post();

		foreach ( array(
			'rooms'    => 'room',
			'sections' => 'map',
		) as $name => $key ) {
			$row = array(
				"field_link_tests_{$key}_photo"    => $this->image_id,
				"field_link_tests_{$key}_hotspots" => $this->linked_hotspots( $link ),
			);
			update_field( "field_link_tests_{$name}", array( 'sections' === $name ? array( 'acf_fc_layout' => 'map' ) + $row : $row ), $post_id );

			foreach ( array(
				'post' => false,
				'page' => true,
			) as $allowed => $has_link ) {
				$this->set_post_types( array( $allowed ), "field_link_tests_{$key}_hotspots" );
				acf_get_store( 'values' )->reset();

				$this->assertSame( $has_link ? $link : null, get_field( $name, $post_id )[0]['hotspots'][0]['link'], "{$name}, {$allowed}s allowed" );
				foreach ( $this->render_foreign_rows( $name, $post_id, static fn (): string => dotnote_render( 'hotspots' ) ) as $html ) {
					$this->assertSame( $has_link, str_contains( $html, '<a ' ), "{$name}, {$allowed}s allowed" );
				}
				$this->assertSame( $link, $this->next_request_link( $post_id ), 'The top-level field allows every type.' );
			}
		}
	}

	/**
	 * Hotspot Fields in ACF blocks follow their "Post types" on the page and in
	 * the block editor's preview, and keep the stored Link.
	 *
	 * @dataProvider provide_every_block_name
	 *
	 * @param string $block_name Test block.
	 */
	public function test_post_types_apply_in_acf_blocks( string $block_name ): void {
		$link = $this->link_of_type( 'post' );
		$key  = 'field_' . str_replace( array( 'acf/', '-' ), array( '', '_' ), $block_name ) . '_hotspots';
		wp_set_current_user( self::factory()->user->create( array( 'role' => 'editor' ) ) );
		$block = $this->block_markup( $block_name, $this->image_id, array( self::UNLINKED + array( 'link' => self::stored( $link ) ) ) );

		$this->set_post_types( array( 'post' ), $key );
		$post_id = $this->create_post_with_blocks( $block );
		$this->go_to( get_permalink( $post_id ) );
		the_post();
		$content = get_the_content();

		$preview = $this->render_block_preview( $block, $post_id );
		$this->assertStringContainsString( 'popovertarget', $preview );
		$this->assertStringNotContainsString( '<a ', $preview );
		$html = $this->render_blocks( $content );
		$this->assertStringContainsString( 'popovertarget', $html );
		$this->assertStringNotContainsString( '<a ', $html );

		$this->set_post_types( array( 'page' ), $key );
		acf_get_store( 'values' )->reset();
		$this->assertRendersLink( $link, $this->render_blocks( $content ), 'Allowed again.' );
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
	 * Limiting the post types costs no queries, on a page or in the editor,
	 * whether the Linked Posts are of an allowed type or not.
	 */
	public function test_the_post_types_setting_needs_no_more_queries(): void {
		wp_set_current_user( self::factory()->user->create( array( 'role' => 'editor' ) ) );
		$hotspots = array();
		foreach ( array( 'post', 'page', 'post', 'page' ) as $post_type ) {
			$hotspots[] = self::UNLINKED + array( 'link' => self::post_link( self::factory()->post->create( array( 'post_type' => $post_type ) ) ) );
		}
		$post_id = $this->create_post( wp_slash( $hotspots ) );
		$queries = array();

		foreach ( array(
			'all'  => array(),
			'some' => array( 'post' ),
			'gone' => array( 'link_test_gone' ),
		) as $setting => $post_types ) {
			$this->set_post_types( $post_types );
			foreach ( array(
				'page'   => fn (): string => dotnote_render( 'hotspots', $post_id ),
				'editor' => fn (): string => $this->field_html( $post_id ),
			) as $where => $render ) {
				acf_get_store( 'values' )->reset();
				wp_cache_flush();
				$before = get_num_queries();
				$this->assertStringContainsString( 'Jerry', $render() );

				$queries[ $where ][ $setting ] = get_num_queries() - $before;
			}
		}

		foreach ( $queries as $where => $counts ) {
			$this->assertLessThanOrEqual( $counts['all'], $counts['some'], "Some types, {$where}." );
			$this->assertLessThanOrEqual( $counts['all'], $counts['gone'], "No type, {$where}." );
		}
	}

	/**
	 * A Link of type Post without a post is no Link, and raises no validation
	 * error.
	 *
	 * @dataProvider provide_no_posts
	 *
	 * @param array<string, mixed> $post What the Link says about its post.
	 */
	public function test_a_post_link_without_a_post_is_dropped( array $post ): void {
		// The global post must not take the place of a missing one.
		$this->go_to( get_permalink( $this->create_post( array() ) ) );
		the_post();

		$link  = $post + array(
			'type' => 'post',
			'url'  => 'https://example.org/',
			'text' => 'Go there',
		);
		$value = wp_slash( wp_json_encode( array( self::UNLINKED + array( 'link' => $link ) ) ) );

		acf_reset_validation_errors();
		$this->assertTrue( (bool) acf_validate_value( $value, get_field_object( 'field_hotspot_tests_hotspots' ), 'acf[field_hotspot_tests_hotspots]' ) );
		$this->assertFalse( acf_get_validation_errors() );

		$post_id = $this->create_post( $value );
		$this->assertNull( get_post_meta( $post_id, 'hotspots', true )[0]['link'] );
		$this->assertSame( array( self::UNLINKED + array( 'link' => null ) ), get_field( 'hotspots', $post_id ) );
	}

	/**
	 * Post IDs that are none.
	 *
	 * @return array<string, array{array<string, mixed>}>
	 */
	public static function provide_no_posts(): array {
		$ids   = array(
			'null'         => null,
			'zero'         => 0,
			'negative'     => -1,
			'empty'        => '',
			'text'         => 'abc',
			'number first' => '1 OR 1',
			'fraction'     => 1.5,
			'boolean'      => true,
			'list'         => array( 1 ),
		);
		$cases = array( 'missing' => array( array() ) );

		foreach ( $ids as $name => $id ) {
			$cases[ $name ] = array( array( 'post_id' => $id ) );
		}

		return $cases;
	}

	/**
	 * A post ID in a string, as other code may save it, is accepted.
	 */
	public function test_a_post_id_may_be_a_numeric_string(): void {
		$target_id = self::factory()->post->create();

		$this->assertSame( $target_id, $this->saved_link( self::post_link( (string) $target_id ) )['post_id'] );
	}

	/**
	 * A Link with two destinations keeps the one its type names: the URL next
	 * to a post ID is never used, not even when rendering.
	 */
	public function test_a_post_link_ignores_any_other_url(): void {
		$target_id = self::factory()->post->create();
		$link      = array( 'url' => 'https://evil.example/' ) + self::post_link( $target_id );
		$expected  = array( 'url' => get_permalink( $target_id ) ) + $link;

		$this->assertEquals( $expected, $this->saved_link( $link ) );
		$this->assertRendersLink( $expected, dotnote_render_hotspots( array( self::UNLINKED + array( 'link' => $link ) ), $this->image_id ), 'dotnote_render_hotspots()' );
	}

	/**
	 * What get_field() returns for a Link to a post can be saved again.
	 */
	public function test_a_post_link_from_get_field_can_be_saved_again(): void {
		$link    = $this->link_of_type( 'post' );
		$post_id = $this->create_post( wp_slash( get_field( 'hotspots', $this->create_post( $this->linked_hotspots( $link ) ) ) ) );

		$this->assertEquals( self::stored( $link ), get_post_meta( $post_id, 'hotspots', true )[0]['link'] );
		$this->assertSame( $link, get_field( 'hotspots', $post_id )[0]['link'] );
	}

	/**
	 * The editor gets the title and type of the Linked Posts its user can see,
	 * public or not, and nothing but the ID of the others, whose Links stay.
	 */
	public function test_the_editor_shows_a_hidden_linked_post_only_to_who_can_see_it(): void {
		$owner_id = self::factory()->user->create( array( 'role' => 'author' ) );
		$other_id = self::factory()->user->create( array( 'role' => 'author' ) );
		$titles   = array(
			'publish' => 'Public &amp; "open" <em>chair</em>',
			'draft'   => 'Drafted &amp;quot;chair',
			'private' => 'Private chair',
			'trash'   => 'Trashed chair',
		);
		$hotspots = array();
		foreach ( $titles as $status => $title ) {
			$target_id  = self::factory()->post->create(
				array(
					'post_type'   => 'post',
					'post_title'  => $title,
					'post_author' => $owner_id,
				)
			);
			$hotspots[] = self::UNLINKED + array( 'link' => self::post_link( $target_id ) );
			wp_update_post(
				array(
					'ID'          => $target_id,
					'post_status' => $status,
				)
			);
		}
		$deleted_id = self::factory()->post->create();
		wp_delete_post( $deleted_id, true );
		$hotspots[] = self::UNLINKED + array( 'link' => self::post_link( $deleted_id ) );
		$post_id    = $this->create_post( $hotspots );

		$public = 'Public & “open” chair';
		foreach ( array(
			array( $owner_id, array( $public, 'Drafted &quot;chair', 'Private chair', 'Trashed chair' ) ),
			array( $other_id, array( $public ) ),
			array( 0, array( $public ) ),
		) as list( $user_id, $expected ) ) {
			wp_set_current_user( $user_id );
			$html    = $this->in_block_editor( fn () => $this->field_html( $post_id ) );
			$control = $this->parse( $html )->query( '//*[@data-linked-posts]' )->item( 0 );
			$posts   = json_decode( $control->getAttribute( 'data-linked-posts' ), true );

			$this->assertSame( $expected, array_column( $posts, 'title' ) );
			$this->assertSame( array( 'Post' ), array_unique( array_column( $posts, 'type' ) ) );
			$this->assertSame( count( $expected ) > 1, str_contains( $html, 'Drafted ' ) );

			$value = $this->parse( $html )->query( '//input[@type="hidden"]' )->item( 0 )->getAttribute( 'value' );
			$this->save_hotspots( $post_id, wp_slash( $value ) );
			$this->assertEquals( array_column( $hotspots, 'link' ), array_column( get_post_meta( $post_id, 'hotspots', true ), 'link' ), 'Saving keeps every Link.' );
		}
	}

	/**
	 * A request to the REST API, which gives stored values, does not name a
	 * Linked Post to who cannot see it, in a repeater row either.
	 */
	public function test_the_rest_api_does_not_expose_a_hidden_linked_post(): void {
		$hotspots_field = array(
			'key'                => 'field_link_tests_rest_hotspots',
			'label'              => 'Hotspots',
			'name'               => 'rest_hotspots',
			'type'               => 'dotnote_hotspot',
			'linked_image_field' => 'photo',
		);
		acf_add_local_field_group(
			array(
				'key'          => 'group_link_tests_rest',
				'title'        => 'Link REST tests',
				'show_in_rest' => 1,
				'fields'       => array(
					$hotspots_field,
					array(
						'key'        => 'field_link_tests_rest_rooms',
						'label'      => 'Rooms',
						'name'       => 'rest_rooms',
						'type'       => 'repeater',
						'sub_fields' => array( array( 'key' => 'field_link_tests_rest_room_hotspots' ) + $hotspots_field ),
					),
				),
				'location'     => array(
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

		$public_id = self::factory()->post->create();
		$draft_id  = self::factory()->post->create( array( 'post_status' => 'draft' ) );
		$hotspots  = array( self::UNLINKED + array( 'link' => self::post_link( $public_id ) ), self::UNLINKED + array( 'link' => self::post_link( $draft_id ) ), self::UNLINKED );
		$post_id   = self::factory()->post->create();
		update_field( 'field_link_tests_rest_hotspots', $hotspots, $post_id );
		update_field( 'field_link_tests_rest_rooms', array( array( 'field_link_tests_rest_room_hotspots' => $hotspots ) ), $post_id );
		$editor_id = self::factory()->user->create( array( 'role' => 'editor' ) );

		foreach ( array(
			'a visitor, light'    => array( 0, 'light', array( $public_id, null, null ) ),
			'a visitor, standard' => array( 0, 'standard', array( $public_id, null, null ) ),
			'an editor, light'    => array( $editor_id, 'light', array( $public_id, $draft_id, null ) ),
		) as $who => list( $user_id, $format, $expected ) ) {
			wp_set_current_user( $user_id );
			acf_get_store( 'values' )->reset();
			$request = new WP_REST_Request( 'GET', "/wp/v2/posts/{$post_id}" );
			$request->set_param( 'acf_format', $format );
			$response = rest_do_request( $request );
			$this->assertSame( 200, $response->get_status(), $who );
			$values = $response->get_data()['acf'];

			foreach ( array(
				'field' => $values['rest_hotspots'],
				'row'   => $values['rest_rooms'][0]['rest_hotspots'],
			) as $where => $list ) {
				$this->assertSame( $expected, array_map( static fn ( $hotspot ) => $hotspot['link']['post_id'] ?? null, $list ), "{$who}: {$where}" );
			}
		}
	}

	/**
	 * Every way of rendering a field gives the same links.
	 *
	 * @dataProvider provide_link_types
	 *
	 * @param string $type Type of the Link.
	 */
	public function test_every_entry_point_renders_the_same( string $type ): void {
		$post_id  = $this->create_post( $this->linked_hotspots( $this->link_of_type( $type ) ) );
		$expected = $this->comparable( dotnote_render( 'hotspots', $post_id ) );

		$this->assertStringContainsString( '</a>', $expected );
		$this->assertSame( $expected, $this->comparable( dotnote_render_hotspots( get_field( 'hotspots', $post_id ), $this->image_id ) ) );
		$this->assertSame( $expected, $this->comparable( do_shortcode( sprintf( '[dotnote name="hotspots" post_id="%d"]', $post_id ) ) ) );
	}

	/**
	 * Hotspots in repeater rows and flexible content layouts of another post
	 * than the current one keep their Links.
	 *
	 * @dataProvider provide_link_types
	 *
	 * @param string $type Type of the Link.
	 */
	public function test_links_work_in_rows_and_layouts( string $type ): void {
		$link       = $this->link_of_type( $type );
		$current_id = $this->create_post( array( self::UNLINKED ) );
		$post_id    = $this->create_post( array( self::UNLINKED ) );
		$this->go_to( get_permalink( $current_id ) );
		the_post();

		update_field(
			'field_link_tests_rooms',
			array(
				array(
					'field_link_tests_room_photo'    => $this->image_id,
					'field_link_tests_room_hotspots' => $this->linked_hotspots( $link ),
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
					'field_link_tests_map_hotspots' => $this->linked_hotspots( $link ),
				),
			),
			$post_id
		);

		foreach ( array( 'rooms', 'sections' ) as $name ) {
			$this->assertSame( $link, get_field( $name, $post_id )[0]['hotspots'][0]['link'], $name );

			$entry_points = array(
				'dotnote_render'          => static fn (): string => dotnote_render( 'hotspots' ),
				'shortcode'               => static fn (): string => do_shortcode( '[dotnote name="hotspots"]' ),
				'dotnote_render_hotspots' => fn (): string => dotnote_render_hotspots( get_sub_field( 'hotspots' ), $this->image_id ),
			);
			foreach ( $entry_points as $entry_point => $render ) {
				foreach ( $this->render_foreign_rows( $name, $post_id, $render ) as $html ) {
					$this->assertRendersLink( $link, $html, "{$entry_point} in {$name}" );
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
	 * @param string $type       Type of the Link.
	 */
	public function test_links_work_in_acf_blocks( string $block_name, string $type ): void {
		$link = $this->link_of_type( $type );
		wp_set_current_user( self::factory()->user->create( array( 'role' => 'editor' ) ) );
		$block   = $this->block_markup( $block_name, $this->image_id, array( self::UNLINKED + array( 'link' => $link ) ) );
		$post_id = $this->create_post_with_blocks( $block );

		$this->assertRendersLink( $link, $this->render_block_preview( $block, $post_id ), 'editor preview' );

		$this->go_to( get_permalink( $post_id ) );
		the_post();
		$content = get_the_content();

		$this->assertRendersLink( $link, $this->render_blocks( $content ), 'dotnote_render()' );
		$this->assertRendersLink( $link, $this->render_blocks( $content, static fn () => do_shortcode( '[dotnote name="hotspots"]' ) ), 'shortcode' );
		$this->assertRendersLink( $link, $this->render_blocks( $content, fn () => dotnote_render_hotspots( get_field( 'hotspots' ), $this->image_id ) ), 'dotnote_render_hotspots()' );
	}

	/**
	 * Every test block, storing its values in the block or in post meta, with
	 * each type of Link.
	 *
	 * @return array<string, array{string, string}>
	 */
	public static function provide_every_block(): array {
		$cases = array();

		foreach ( self::block_names() + array( 'ACF block saving to post meta' => array( self::META_BLOCK ) ) as $name => list( $block_name ) ) {
			foreach ( self::provide_link_types() as $link => list( $type ) ) {
				$cases[ "{$name}, {$link}" ] = array( $block_name, $type );
			}
		}

		return $cases;
	}

	/**
	 * The types a Link can have.
	 *
	 * @return array<string, array{string}>
	 */
	public static function provide_link_types(): array {
		return array(
			'linking to a URL'  => array( 'url' ),
			'linking to a post' => array( 'post' ),
		);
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
		$post    = array( 'text' => 'Chairs' ) + $this->link_of_type( 'post' );
		$post_id = $this->create_post_with_blocks(
			$this->block_markup( self::META_BLOCK, $this->image_id, array( self::UNLINKED + array( 'link' => $link ), self::UNLINKED + array( 'link' => $dropped ), self::UNLINKED + array( 'link' => $post ) ) )
		);

		$this->assertEquals( array( $link, null, $post ), array_column( (array) get_field( 'hotspots', $post_id ), 'link' ) );
		$this->assertEquals( self::stored( $post ), get_post_meta( $post_id, 'hotspots', true )[2]['link'] );
		$this->assertStringNotContainsString( 'javascript', (string) wp_json_encode( get_post_meta( $post_id, 'hotspots', true ) ) );
	}

	/**
	 * A preview shows the Link being previewed, not the one of the published
	 * post.
	 *
	 * @dataProvider provide_link_types
	 *
	 * @param string $type Type of the previewed Link.
	 */
	public function test_a_preview_shows_the_previewed_link( string $type ): void {
		$previewed = array( 'text' => 'Previewed' ) + $this->link_of_type( $type );
		$published = array( 'url' => '/published' ) + self::LINK;
		$post_id   = $this->create_post( $this->linked_hotspots( $published ) );

		$this->go_to_preview(
			$post_id,
			static function ( int $revision_id ) use ( $previewed ): void {
				update_metadata( 'post', $revision_id, 'hotspots', wp_slash( array( self::UNLINKED + array( 'link' => self::stored( $previewed ) ) ) ) );
			}
		);

		$this->assertEquals( $previewed, get_field( 'hotspots', $post_id )[0]['link'] );
		$this->assertRendersLink( $previewed, dotnote_render( 'hotspots' ), 'dotnote_render()' );
		$this->assertRendersLink( $previewed, do_shortcode( '[dotnote name="hotspots"]' ), 'shortcode' );
	}

	/**
	 * A preview shows no link to a Linked Post visitors cannot see, though
	 * the editor previewing can.
	 */
	public function test_a_preview_shows_no_link_to_a_draft(): void {
		$draft_id = self::factory()->post->create( array( 'post_status' => 'draft' ) );
		$post_id  = $this->create_post( $this->linked_hotspots() );

		$this->go_to_preview(
			$post_id,
			static function ( int $revision_id ) use ( $draft_id ): void {
				update_metadata( 'post', $revision_id, 'hotspots', wp_slash( array( self::UNLINKED + array( 'link' => self::post_link( $draft_id ) ) ) ) );
			}
		);

		$this->assertTrue( current_user_can( 'read_post', $draft_id ) );
		$this->assertNull( get_field( 'hotspots', $post_id )[0]['link'] );
		$this->assertStringNotContainsString( '<a ', dotnote_render( 'hotspots' ) );
	}

	/**
	 * Restoring a revision brings back the Link it had.
	 *
	 * @dataProvider provide_link_types
	 *
	 * @param string $type Type of the Link.
	 */
	public function test_restoring_a_revision_restores_the_link( string $type ): void {
		$link        = $this->link_of_type( $type );
		$post_id     = $this->create_post( $this->linked_hotspots( $link ) );
		$revision_id = _wp_put_post_revision( get_post( $post_id ) );
		$this->assertIsInt( $revision_id );
		acf_copy_postmeta( $post_id, $revision_id );

		$this->save_hotspots( $post_id, array( self::UNLINKED ) );
		$this->assertNull( get_field( 'hotspots', $post_id )[0]['link'] );

		wp_restore_post_revision( $revision_id );
		// The next request reads the restored values, not this one's cache.
		acf_get_store( 'values' )->reset();

		$this->assertSame( $link, get_field( 'hotspots', $post_id )[0]['link'] );
	}

	/**
	 * One Hotspot with a Link, slashed as ACF expects a list with backslashes.
	 *
	 * @param array<string, mixed> $link Link.
	 * @return array<int, array<string, mixed>>
	 */
	private function linked_hotspots( array $link = self::LINK ): array {
		return wp_slash( array( self::UNLINKED + array( 'link' => $link ) ) );
	}

	/**
	 * A Link as get_field() returns it, which can be saved too: LINK, or one
	 * to a new page with the same Link Text.
	 *
	 * @param string $type Type of the Link.
	 * @return array<string, mixed>
	 */
	private function link_of_type( string $type ): array {
		if ( 'url' === $type ) {
			return self::LINK;
		}

		$target_id = self::factory()->post->create( array( 'post_type' => 'page' ) );

		return array(
			'type'    => 'post',
			'url'     => get_permalink( $target_id ),
			'text'    => self::LINK['text'],
			'post_id' => $target_id,
		);
	}

	/**
	 * A Link to a post as the editor submits it and the field stores it.
	 *
	 * @param mixed $post_id Linked Post.
	 * @return array<string, mixed>
	 */
	private static function post_link( $post_id ): array {
		return array(
			'type'    => 'post',
			'post_id' => $post_id,
			'text'    => 'Go there',
		);
	}

	/**
	 * What the field stores of a Link: nothing derived from the Linked Post.
	 *
	 * @param array<string, mixed> $link Link as get_field() returns it.
	 * @return array<string, mixed>
	 */
	private static function stored( array $link ): array {
		return 'post' === $link['type'] ? array_diff_key( $link, array( 'url' => true ) ) : $link;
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
	 * The Link of a post's first Hotspot as the next request reads it: ACF
	 * keeps the values it has read for the rest of the current one.
	 *
	 * @param int $post_id Post ID.
	 * @return array<string, mixed>|null
	 */
	private function next_request_link( int $post_id ): ?array {
		acf_get_store( 'values' )->reset();

		return get_field( 'hotspots', $post_id )[0]['link'];
	}

	/**
	 * Gives a Hotspot Field another "Post types" setting, as the next request
	 * reads it.
	 *
	 * @param mixed  $setting The setting; null for a field without it.
	 * @param string $key     Field key.
	 */
	private function set_post_types( $setting, string $key = 'field_hotspot_tests_hotspots' ): void {
		$field = acf_get_local_store( 'fields' )->get( $key );
		$this->assertIsArray( $field );
		$this->changed_fields += array( $key => $field );
		unset( $field['post_types'] );

		acf_get_local_store( 'fields' )->set( $key, null === $setting ? $field : array( 'post_types' => $setting ) + $field );
		acf_get_store( 'fields' )->reset();
		acf_get_store( 'values' )->reset();
	}

	/**
	 * The post types the editor may search for a post's Hotspots.
	 *
	 * @param int $post_id Post ID.
	 * @return list<string>
	 */
	private function editor_post_types( int $post_id ): array {
		return json_decode( $this->read_attribute( $this->field_html( $post_id ), '//*[@data-post-types]', 'data-post-types' ), true );
	}

	/**
	 * The Hotspot Field of a post as ACF shows it in the editor.
	 *
	 * @param int $post_id Post ID.
	 */
	private function field_html( int $post_id ): string {
		acf_get_store( 'values' )->reset();
		$field          = acf_get_field( 'field_hotspot_tests_hotspots' );
		$field['value'] = acf_get_value( $post_id, $field );

		ob_start();
		acf_render_field_wrap( $field );

		return (string) ob_get_clean();
	}

	/**
	 * What the editor is told about the Linked Posts of a post's Hotspots.
	 *
	 * @param int $post_id Post ID.
	 * @return array<int, array<string, mixed>> By Linked Post ID.
	 */
	private function editor_posts( int $post_id ): array {
		$control = $this->parse( $this->field_html( $post_id ) )->query( '//*[@data-linked-posts]' )->item( 0 );

		return json_decode( $control->getAttribute( 'data-linked-posts' ), true );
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
	 * @param array<string, mixed> $link    Link.
	 * @param string               $html    Markup.
	 * @param string               $context Where the markup was rendered.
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
