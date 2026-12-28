<?php
/**
 * Hotspot value: the canonical list of Hotspots.
 *
 * @package Dotnote
 */

namespace Dotnote;

defined( 'ABSPATH' ) || exit;

/**
 * Normalizes raw input into the canonical, ordered list of Hotspots. The only
 * place that decides what a valid Hotspot is; used when saving, loading and
 * rendering.
 *
 * A Link to a post has two shapes. Stored, it holds only what the editor
 * chose: `{ type: 'post', post_id: int, text: string }`. Resolved, for
 * visitors and theme developers, it also has the post's current permalink:
 * `{ type: 'post', url: string, text: string, post_id: int }`, plus
 * `featured_image: int` when the field shows featured images and the post has
 * one visitors may see; or there is no Link at all, when visitors cannot see
 * the post. A Link to a URL is the same in both:
 * `{ type: 'url', url: string, text: string }`.
 */
final class Hotspot_Value {

	/**
	 * Schemes a URL Link may have.
	 */
	public const URL_SCHEMES = array( 'http', 'https', 'mailto', 'tel' );

	/**
	 * How often a URL is decoded and sanitized before giving up on it.
	 */
	private const MAX_URL_PASSES = 10;

	/**
	 * Turns raw input into a list of Hotspots.
	 *
	 * Accepts a list or its JSON encoding (as the editor submits it). Each
	 * Hotspot becomes
	 * `{ x: float, y: float, label: string, description: string, link: ?array }`
	 * with positions clamped to 0–100 and rounded to two decimals, and HTML
	 * stripped from the text (Description keeps its line breaks). Entries that
	 * are not Hotspots are dropped; order is kept.
	 *
	 * A Link is accepted both as stored and as get_field() returns it, as
	 * dotnote_render_hotspots() receives the latter, and comes out as stored:
	 * normalizing a normalized list changes nothing. A Link that is not valid
	 * becomes null.
	 *
	 * @param mixed $raw Raw value.
	 * @return list<array{x: float, y: float, label: string, description: string, link: array<string, int|string>|null}>
	 */
	public static function normalize( $raw ): array {
		return self::normalize_list( $raw, false );
	}

	/**
	 * Turns raw input into a list of Hotspots, as normalize() does.
	 *
	 * @param mixed $raw         Raw value.
	 * @param bool  $image_marks Whether a Link to a post that comes with a
	 *                           `featured_image` (as get_field() gives it when
	 *                           the field shows featured images) keeps
	 *                           `featured_image: true` as a mark of it.
	 * @return array Normalized list.
	 */
	private static function normalize_list( $raw, bool $image_marks ): array {
		if ( is_string( $raw ) ) {
			$raw = json_decode( $raw, true );
		}

		if ( ! is_array( $raw ) ) {
			return array();
		}

		$hotspots = array();

		foreach ( $raw as $entry ) {
			$hotspot = self::normalize_hotspot( $entry, $image_marks );

			if ( null !== $hotspot ) {
				$hotspots[] = $hotspot;
			}
		}

		return $hotspots;
	}

	/**
	 * The list of Hotspots to store: without Links to posts that can never be
	 * linked. A Link to a post of a type the field's "Post types" setting does
	 * not allow stays, as one to a hidden post does: resolve() leaves it out
	 * for as long as that is so.
	 *
	 * @param mixed $raw Raw value, as normalize() takes it.
	 * @return array Normalized list.
	 */
	public static function to_store( $raw ): array {
		return self::map_post_links( self::normalize( $raw ), self::each( array( Linked_Post::class, 'may_be_stored' ) ), static fn ( array $link, bool $keep ): ?array => $keep ? $link : null );
	}

	/**
	 * The list of Hotspots for visitors and theme developers, with Links
	 * resolved. The permalink, whether visitors can see the post and its
	 * featured image are always looked up, also for Links that were resolved
	 * before: the post may have changed since.
	 *
	 * @param mixed         $raw             Raw value, as normalize() takes it.
	 * @param string[]|null $types           Post types the field allows (see
	 *                                       Linked_Post::allowed_types()): a
	 *                                       Link to a post of another type is
	 *                                       none. Null for every type that can
	 *                                       be linked.
	 * @param bool|null     $featured_images Whether Links to posts get the
	 *                                       post's featured image, as the
	 *                                       field's setting says. Null for
	 *                                       Links given as get_field() returns
	 *                                       them: those that come with a
	 *                                       featured image do, as the field
	 *                                       that gave them shows them, but
	 *                                       never the one they name.
	 * @return array Normalized list, with resolved Links.
	 */
	public static function resolve( $raw, ?array $types = null, ?bool $featured_images = null ): array {
		$hotspots = self::normalize_list( $raw, null === $featured_images );
		$wants    = static fn ( array $link ): bool => $featured_images ?? ! empty( $link['featured_image'] );

		// Only for posts some Hotspot shows the image of.
		$image_posts = self::post_ids( array_filter( $hotspots, static fn ( array $hotspot ): bool => null !== $hotspot['link'] && $wants( $hotspot['link'] ) ) );

		return self::map_post_links(
			$hotspots,
			static function ( array $post_ids ) use ( $types, $image_posts ): array {
				$urls   = array_map( static fn ( int $post_id ): ?string => Linked_Post::url( $post_id, $types ), array_combine( $post_ids, $post_ids ) );
				$images = Linked_Post::featured_images( array_keys( array_filter( array_intersect_key( $urls, array_flip( $image_posts ) ) ) ) );

				return array_map( static fn ( int $post_id ): array => array( $urls[ $post_id ], $images[ $post_id ] ?? null ), array_combine( $post_ids, $post_ids ) );
			},
			static function ( array $link, array $post ) use ( $wants ): ?array {
				list( $url, $image ) = $post;
				if ( null === $url ) {
					return null;
				}

				$resolved = array(
					'type'    => 'post',
					'url'     => $url,
					'text'    => $link['text'],
					'post_id' => $link['post_id'],
				);

				return null !== $image && $wants( $link ) ? $resolved + array( 'featured_image' => $image ) : $resolved;
			}
		);
	}

	/**
	 * The list of Hotspots as stored, without Links to posts the current user
	 * cannot see.
	 *
	 * @param mixed $raw Raw value, as normalize() takes it.
	 * @return array Normalized list.
	 */
	public static function visible_to_user( $raw ): array {
		return self::map_post_links( self::normalize( $raw ), self::each( array( Linked_Post::class, 'is_visible_to_user' ) ), static fn ( array $link, bool $keep ): ?array => $keep ? $link : null );
	}

	/**
	 * Replaces the Links to posts of a normalized list. Each post is looked
	 * up once, also when several Hotspots link to it.
	 *
	 * @param array    $hotspots Normalized list.
	 * @param callable $look_up  Receives the IDs of the Linked Posts, loaded;
	 *                           returns, by post ID, what $replace needs to
	 *                           know about each.
	 * @param callable $replace  Receives a stored Link to a post, and what
	 *                           $look_up returned for it; returns the Link to
	 *                           use, or null for none.
	 */
	private static function map_post_links( array $hotspots, callable $look_up, callable $replace ): array {
		$post_ids = array_values( array_unique( self::post_ids( $hotspots ) ) );
		Linked_Post::prime( $post_ids );
		$answers = $look_up( $post_ids );

		return array_map(
			static function ( array $hotspot ) use ( $answers, $replace ): array {
				if ( 'post' === ( $hotspot['link']['type'] ?? null ) ) {
					$hotspot['link'] = $replace( $hotspot['link'], $answers[ $hotspot['link']['post_id'] ] );
				}

				return $hotspot;
			},
			$hotspots
		);
	}

	/**
	 * A look-up for map_post_links() that asks about each post on its own.
	 *
	 * @param callable $look_up Receives a post ID; returns what to know about it.
	 */
	private static function each( callable $look_up ): \Closure {
		return static fn ( array $post_ids ): array => array_combine( $post_ids, array_map( $look_up, $post_ids ) );
	}

	/**
	 * The IDs of the posts Hotspots link to.
	 *
	 * @param array $hotspots Normalized list.
	 * @return list<int>
	 */
	public static function post_ids( array $hotspots ): array {
		return array_column( array_column( $hotspots, 'link' ), 'post_id' );
	}

	/**
	 * Encodes a list of Hotspots, or one Hotspot, as JSON to print in an HTML
	 * attribute with esc_attr().
	 *
	 * The function esc_attr() leaves character references in a text as they
	 * are, and the browser decodes them: a text's own `&quot;` would end its
	 * string in the JSON, and the next save would lose every Hotspot. So the
	 * "&" of a reference to a character JSON does not allow in a string (a
	 * quote, a backslash, or a tab or line break) is written as `\u0026`.
	 * Other references stay, so an "&" that WordPress stored as `&amp;` (as it
	 * does for users without `unfiltered_html`) is still read as "&".
	 *
	 * @param array $data Normalized Hotspots, or one of them.
	 * @return string JSON, not escaped for HTML.
	 */
	public static function to_attribute_json( array $data ): string {
		$breaking = '(?:quot|#0*(?:9|10|13|34|92)|#x0*(?:9|a|d|22|5c));';

		return (string) preg_replace_callback(
			"/&(?:amp;)?{$breaking}/i",
			// Asks esc_attr() what it leaves: in WordPress 6.8 it also turns
			// `&amp;#34;` into a reference to a quote.
			static fn ( array $reference ): string => preg_match( "/&{$breaking}/i", esc_attr( $reference[0] ) )
				? '\u0026' . substr( $reference[0], 1 )
				: $reference[0],
			(string) wp_json_encode( $data )
		);
	}

	/**
	 * Normalizes one entry, or returns null when it is not a Hotspot.
	 *
	 * @param mixed $entry       Raw entry.
	 * @param bool  $image_marks See normalize_list().
	 * @return array{x: float, y: float, label: string, description: string, link: array<string, int|string|bool>|null}|null
	 */
	private static function normalize_hotspot( $entry, bool $image_marks ): ?array {
		if ( ! is_array( $entry ) || ! isset( $entry['x'], $entry['y'] ) ) {
			return null;
		}

		$label       = $entry['label'] ?? '';
		$description = $entry['description'] ?? '';

		if ( ! self::is_position( $entry['x'] ) || ! self::is_position( $entry['y'] ) || ! is_scalar( $label ) || ! is_scalar( $description ) ) {
			return null;
		}

		return array(
			'x'           => self::position( $entry['x'] ),
			'y'           => self::position( $entry['y'] ),
			'label'       => self::text( (string) $label, false ),
			'description' => self::text( (string) $description, true ),
			'link'        => self::link( $entry['link'] ?? null, $image_marks ),
		);
	}

	/**
	 * Normalizes a Link, keeping only what belongs to its type, or returns
	 * null when it is missing, half-done or not allowed.
	 *
	 * @param mixed $raw         Raw Link, as stored or as get_field() returns it.
	 * @param bool  $image_marks See normalize_list().
	 * @return array{type: 'post', post_id: int, text: string, featured_image?: true}|array{type: 'url', url: string, text: string}|null
	 */
	private static function link( $raw, bool $image_marks ): ?array {
		if ( ! is_array( $raw ) ) {
			return null;
		}

		$text = $raw['text'] ?? '';
		$text = is_scalar( $text ) ? self::text( (string) $text, false ) : '';

		switch ( $raw['type'] ?? null ) {
			case 'post':
				$post_id = self::post_id( $raw['post_id'] ?? null );
				if ( 0 === $post_id ) {
					return null;
				}

				$link = array(
					'type'    => 'post',
					'post_id' => $post_id,
					'text'    => $text,
				);

				return $image_marks && self::post_id( $raw['featured_image'] ?? null ) > 0 ? $link + array( 'featured_image' => true ) : $link;

			case 'url':
				$url = $raw['url'] ?? '';
				$url = is_string( $url ) ? self::url( $url ) : '';

				return '' === $url ? null : array(
					'type' => 'url',
					'url'  => $url,
					'text' => $text,
				);
		}

		return null;
	}

	/**
	 * A post ID, given as a number or as its digits.
	 *
	 * @param mixed $value Raw post ID.
	 * @return int The ID, or 0 when it is none.
	 */
	private static function post_id( $value ): int {
		return is_int( $value ) || ( is_string( $value ) && ctype_digit( $value ) ) ? max( 0, (int) $value ) : 0;
	}

	/**
	 * A URL a Link may point to: an `http(s)`, `mailto:` or `tel:` address, or
	 * a site path starting with `/`.
	 *
	 * @param string $url Raw URL.
	 * @return string The URL, or an empty string when it is not allowed.
	 */
	private static function url( string $url ): string {
		$url     = wp_check_invalid_utf8( $url );
		$schemes = implode( '|', self::URL_SCHEMES );
		$passes  = 0;

		// Sanitizing removes characters, which can put a new character
		// reference together: repeat until nothing changes. Only a contrived
		// address needs more than a few passes, and a `clean_url` filter could
		// change it forever, so give up on one that does not settle.
		do {
			if ( ++$passes > self::MAX_URL_PASSES ) {
				return '';
			}

			$before = $url;
			$url    = trim( self::decode_references( $url ) );

			// Before sanitizing, as esc_url_raw() puts "http://" in front of an
			// address without a scheme.
			if ( ! preg_match( "~^(?:/|(?:{$schemes}):)~i", $url ) ) {
				return '';
			}

			$url = esc_url_raw( $url, self::URL_SCHEMES );
		} while ( $url !== $before );

		// After sanitizing, as that removes characters: browsers read "//host"
		// as another site, not as a path.
		return preg_match( '~^(?:/(?!/)|https?://[^/?#]|(?:mailto|tel):.)~i', $url ) ? $url : '';
	}

	/**
	 * Decodes ampersands and numeric character references, as a browser does
	 * with a link's address: "/&#47;host" is "//host" to it. WordPress also
	 * encodes the ampersands of an ACF block saved by a user without the
	 * `unfiltered_html` capability. Other named references stay: esc_url() keeps
	 * none that stands for a slash, a tab or a line break.
	 *
	 * Not wp_kses_decode_entities(), which only knows single-byte characters.
	 *
	 * @param string $url URL.
	 */
	private static function decode_references( string $url ): string {
		$url = (string) preg_replace( '/&(?:(?:amp|#0*38|#x0*26);)+/i', '&', $url );

		return (string) preg_replace_callback(
			'/&#(?:[0-9]+|x[0-9a-f]+);/i',
			static fn ( array $reference ): string => html_entity_decode( $reference[0], ENT_QUOTES | ENT_HTML401, 'UTF-8' ),
			$url
		);
	}

	/**
	 * Whether a value can be read as a position.
	 *
	 * @param mixed $value Raw position.
	 */
	private static function is_position( $value ): bool {
		return ( is_int( $value ) || is_float( $value ) || is_string( $value ) ) && is_numeric( $value ) && is_finite( (float) $value );
	}

	/**
	 * A position in percent: clamped to 0–100, rounded to two decimals.
	 *
	 * @param int|float|string $value Numeric position.
	 */
	private static function position( $value ): float {
		return round( min( 100.0, max( 0.0, (float) $value ) ), 2 );
	}

	/**
	 * Plain text without HTML, trimmed.
	 *
	 * @param string $text             Raw text.
	 * @param bool   $keep_line_breaks Whether line breaks survive (normalized to "\n").
	 */
	private static function text( string $text, bool $keep_line_breaks ): string {
		$text = wp_check_invalid_utf8( $text );

		if ( ! $keep_line_breaks ) {
			return wp_strip_all_tags( $text, true );
		}

		return wp_strip_all_tags( str_replace( array( "\r\n", "\r" ), "\n", $text ) );
	}
}
