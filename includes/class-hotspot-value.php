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
		$url     = trim( wp_check_invalid_utf8( $url ) );
		$schemes = implode( '|', self::URL_SCHEMES );

		// Before sanitizing, as esc_url_raw() puts "http://" in front of an
		// address without a scheme.
		if ( ! preg_match( "~^(?:/|(?:{$schemes}):)~i", $url ) ) {
			return '';
		}

		$url = esc_url_raw( $url, self::URL_SCHEMES );

		// WordPress encodes the ampersands of an ACF block saved by a user
		// without the `unfiltered_html` capability.
		$url = (string) preg_replace( '/&(?:(?:amp|#0*38);)+/i', '&', $url );

		// After sanitizing, as that removes characters: browsers read "//host"
		// as another site, not as a path.
		return preg_match( '~^(?:/(?!/)|https?://[^/?#]|(?:mailto|tel):.)~i', $url ) ? $url : '';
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
