<?php
/**
 * Renderer: frontend markup for Hotspots on an image.
 *
 * @package Dotnote
 */

namespace Dotnote;

defined( 'ABSPATH' ) || exit;

/**
 * Produces the frontend markup of a Hotspot Field. Every render entry point
 * (shortcode, dotnote_render(), dotnote_render_hotspots()) ends up
 * here, so they all produce the same markup, apart from the Popover IDs:
 * those are unique per request, so a field rendered twice on a page (say a
 * shortcode in the content and dotnote_render() in the template) is
 * still valid HTML and each button opens its own Popover, with or without
 * JavaScript. The block editor shows ACF block previews rendered by
 * separate requests side by side, so there the IDs also carry a random part.
 */
final class Renderer {

	/**
	 * Handle of the frontend stylesheet.
	 */
	public const STYLE_HANDLE = 'dotnote-for-acf';

	/**
	 * Handle of the frontend script, which positions the Popovers and
	 * dispatches the `dotnote:open` event.
	 */
	public const SCRIPT_HANDLE = 'dotnote-for-acf';

	/**
	 * Registers (does not enqueue) the frontend assets.
	 */
	public static function register_assets(): void {
		wp_register_style(
			self::STYLE_HANDLE,
			plugins_url( 'assets/css/dotnote.css', PLUGIN_FILE ),
			array(),
			VERSION
		);

		wp_register_script(
			self::SCRIPT_HANDLE,
			plugins_url( 'assets/js/dotnote.js', PLUGIN_FILE ),
			array(),
			VERSION,
			array(
				'in_footer' => true,
				'strategy'  => 'defer',
			)
		);
	}

	/**
	 * Renders the image with one button per Hotspot, in list order.
	 *
	 * @param array            $hotspots Hotspots; normalized, and their Links
	 *                                   resolved, before use.
	 * @param int|array|string $image    Attachment ID, ACF image array or image URL.
	 * @param string           $size     Image size.
	 * @return string Markup, or an empty string when there is no image.
	 */
	public static function render( array $hotspots, int|array|string $image, string $size = 'large' ): string {
		$attachment_id = self::attachment_id( $image );

		if ( ! $attachment_id || ! wp_attachment_is_image( $attachment_id ) ) {
			return '';
		}

		$image_html = wp_get_attachment_image( $attachment_id, $size );

		if ( '' === $image_html ) {
			return '';
		}

		$hotspots = Hotspot_Value::resolve( $hotspots );
		$id_base  = wp_unique_id( self::id_prefix() );
		$buttons  = '';

		foreach ( $hotspots as $index => $hotspot ) {
			$buttons .= self::hotspot( $hotspot, $index, $id_base . '-' . ( $index + 1 ) );
		}

		wp_enqueue_style( self::STYLE_HANDLE );
		wp_enqueue_script( self::SCRIPT_HANDLE );

		return '<div class="dotnote">' . $image_html . $buttons . '</div>';
	}

	/**
	 * One Hotspot: its button and, right after it, the Popover it opens: the
	 * Linked Post's featured image, the Label, the Description and the link,
	 * each when there is one. The markup of a Hotspot without a Link never
	 * mentions Links: it stays the same as before Links existed.
	 *
	 * @param array  $hotspot    Hotspot (see Hotspot_Value::resolve()).
	 * @param int    $index      Position in the list, from 0.
	 * @param string $popover_id ID of the Popover.
	 */
	private static function hotspot( array $hotspot, int $index, string $popover_id ): string {
		$name = '' !== $hotspot['label']
			? $hotspot['label']
			/* translators: %d: position of the Hotspot in the list, starting at 1. */
			: sprintf( __( 'Hotspot %d', 'dotnote-for-acf' ), $index + 1 );

		$description = '' !== $hotspot['description']
			? sprintf( '<p class="dotnote__popover-description">%s</p>', nl2br( esc_html( $hotspot['description'] ), false ) )
			: '';

		$data     = $hotspot;
		$link     = '';
		$label_id = '';
		$image    = isset( $hotspot['link']['featured_image'] ) ? self::featured_image( $hotspot['link']['featured_image'] ) : '';

		if ( null === $hotspot['link'] ) {
			// The frontend script reads a missing Link as null.
			unset( $data['link'] );
		} else {
			// "Read more" alone does not say about what: the Label does.
			$label_id = '' === $hotspot['link']['text'] ? $popover_id . '-label' : '';
			$link     = self::link( $hotspot['link'], $label_id );
		}

		return sprintf(
			'<button type="button" class="dotnote__hotspot" style="%1$s" popovertarget="%2$s" data-hotspot="%3$s"><span class="dotnote__label">%4$s</span></button>'
			. '<div class="dotnote__popover" id="%2$s" popover="auto">%8$s<p class="dotnote__popover-label"%6$s>%4$s</p>%5$s%7$s</div>',
			esc_attr( sprintf( 'left: %s%%; top: %s%%;', self::number( $hotspot['x'] ), self::number( $hotspot['y'] ) ) ),
			esc_attr( $popover_id ),
			esc_attr( Hotspot_Value::to_attribute_json( $data ) ),
			esc_html( $name ),
			$description,
			'' !== $label_id ? sprintf( ' id="%s"', esc_attr( $label_id ) ) : '',
			$link,
			$image
		);
	}

	/**
	 * The featured image at the top of a Popover, in the `medium` size, with
	 * the alternative text of the media library. Without one, the image is
	 * left out of the accessibility tree (an empty `alt`), as the Label that
	 * follows names the Hotspot: a title or file name in its place would only
	 * repeat it or mean nothing.
	 *
	 * The Popover is hidden until a visitor opens it, so the image loads only
	 * then (`loading="lazy"`, which also makes WordPress give `sizes="auto"`,
	 * the width it takes up in the Popover). Its `width` and `height` keep
	 * its room while it loads, so the Popover keeps its size and place.
	 *
	 * @param int $attachment_id Attachment ID.
	 * @return string Markup; empty when WordPress has no image for it.
	 */
	private static function featured_image( int $attachment_id ): string {
		return wp_get_attachment_image(
			$attachment_id,
			'medium',
			false,
			array(
				'class'   => 'dotnote__popover-image',
				'loading' => 'lazy',
			)
		);
	}

	/**
	 * The link at the end of a Popover: the Link Text, or "Read more".
	 *
	 * @param array{type: string, url: string, text: string} $link            Resolved Link.
	 * @param string                                         $described_by_id ID of the element describing it; empty for none.
	 */
	private static function link( array $link, string $described_by_id ): string {
		return sprintf(
			'<a class="dotnote__popover-link" href="%1$s"%2$s>%3$s</a>',
			esc_url( $link['url'], Hotspot_Value::URL_SCHEMES ),
			'' !== $described_by_id ? sprintf( ' aria-describedby="%s"', esc_attr( $described_by_id ) ) : '',
			esc_html( '' !== $link['text'] ? $link['text'] : __( 'Read more', 'dotnote-for-acf' ) )
		);
	}

	/**
	 * Prefix of the Popover IDs. A request counter alone keeps them unique on
	 * a page built by one request. In the admin and in REST and Ajax
	 * requests, which is where the block editor gets ACF block previews from,
	 * a request may build just one block's preview, and the editor shows
	 * several side by side: there the prefix also carries a random part.
	 */
	private static function id_prefix(): string {
		static $random = null;

		if ( ! is_admin() && ! wp_doing_ajax() && ! wp_is_serving_rest_request() ) {
			return 'dotnote-';
		}

		$random ??= substr( md5( wp_generate_uuid4() ), 0, 8 );

		return "dotnote-{$random}-";
	}

	/**
	 * The attachment ID behind an image given as ID, array or URL.
	 *
	 * @param int|array|string $image Attachment ID, ACF image array or image URL.
	 */
	private static function attachment_id( int|array|string $image ): int {
		if ( is_array( $image ) ) {
			$image = $image['ID'] ?? $image['id'] ?? 0;
		}

		if ( is_int( $image ) ) {
			return max( 0, $image );
		}

		if ( ! is_string( $image ) || '' === $image ) {
			return 0;
		}

		if ( ctype_digit( $image ) ) {
			return (int) $image;
		}

		return attachment_url_to_postid( $image );
	}

	/**
	 * A position formatted for CSS, independent of the locale.
	 *
	 * @param float $value Position in percent, with at most two decimals.
	 */
	private static function number( float $value ): string {
		return rtrim( rtrim( number_format( $value, 2, '.', '' ), '0' ), '.' );
	}
}
