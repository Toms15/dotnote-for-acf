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
	 * dotnote_render_hotspots() receives the latter: normalizing a normalized
	 * list changes nothing. A Link that is not valid becomes null.
	 *
	 * @param mixed $raw Raw value.
	 * @return list<array{x: float, y: float, label: string, description: string, link: array{type: string, url: string, text: string}|null}>
	 */
	public static function normalize( $raw ): array {
		if ( is_string( $raw ) ) {
			$raw = json_decode( $raw, true );
		}

		if ( ! is_array( $raw ) ) {
			return array();
		}

		$hotspots = array();

		foreach ( $raw as $entry ) {
			$hotspot = self::normalize_hotspot( $entry );

			if ( null !== $hotspot ) {
				$hotspots[] = $hotspot;
			}
		}

		return $hotspots;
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
	 * @param mixed $entry Raw entry.
	 * @return array{x: float, y: float, label: string, description: string, link: array{type: string, url: string, text: string}|null}|null
	 */
	private static function normalize_hotspot( $entry ): ?array {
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
			'link'        => self::link( $entry['link'] ?? null ),
		);
	}

	/**
	 * Normalizes a Link, keeping only what belongs to its type, or returns
	 * null when it is missing, half-done or not allowed.
	 *
	 * @param mixed $raw Raw Link, as stored or as get_field() returns it.
	 * @return array{type: string, url: string, text: string}|null
	 */
	private static function link( $raw ): ?array {
		if ( ! is_array( $raw ) || 'url' !== ( $raw['type'] ?? null ) ) {
			return null;
		}

		$url  = $raw['url'] ?? '';
		$url  = is_string( $url ) ? self::url( $url ) : '';
		$text = $raw['text'] ?? '';

		if ( '' === $url ) {
			return null;
		}

		return array(
			'type' => 'url',
			'url'  => $url,
			'text' => is_scalar( $text ) ? self::text( (string) $text, false ) : '',
		);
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
