<?php
/**
 * The Hotspot Field ACF field type.
 *
 * @package Dotnote
 */

namespace Dotnote;

defined( 'ABSPATH' ) || exit;

/**
 * An ACF field type holding an ordered list of Hotspots placed on the image of
 * a Linked Image Field.
 */
class Hotspot_Field extends \acf_field {

	/**
	 * Handle of the editor script and stylesheet.
	 */
	private const EDITOR_HANDLE = 'dotnote-for-acf-editor';

	/**
	 * Sets the field type's identity and default settings.
	 */
	public function initialize(): void {
		$this->name     = 'dotnote_hotspot';
		$this->label    = __( 'Hotspot', 'dotnote-for-acf' );
		$this->category = 'content';
		$this->defaults = array(
			'linked_image_field'  => '',
			'post_types'          => array(),
			'show_featured_image' => 0,
		);
	}

	/**
	 * Renders the Hotspot Field's settings in the field group editor.
	 *
	 * @param array $field The field being edited.
	 */
	public function render_field_settings( $field ): void {
		acf_render_field_setting(
			$field,
			array(
				'label'        => __( 'Linked Image Field', 'dotnote-for-acf' ),
				'instructions' => __( 'The field name (not the label) of the image field whose image the Hotspots are placed on.', 'dotnote-for-acf' ),
				'type'         => 'text',
				'name'         => 'linked_image_field',
			)
		);

		acf_render_field_setting(
			$field,
			array(
				'label'        => __( 'Post types', 'dotnote-for-acf' ),
				'instructions' => __( 'The kinds of posts a Hotspot can link to. Leave empty to allow every post type in the list.', 'dotnote-for-acf' ),
				'type'         => 'select',
				'name'         => 'post_types',
				'choices'      => self::post_type_choices( $field['post_types'] ?? array() ),
				'multiple'     => 1,
				'ui'           => 1,
				'allow_null'   => 1,
				'placeholder'  => __( 'All post types', 'dotnote-for-acf' ),
			)
		);

		acf_render_field_setting(
			$field,
			array(
				'label'        => __( 'Show featured image in Popover', 'dotnote-for-acf' ),
				'instructions' => __( 'Shows the featured image of the post a Hotspot links to at the top of its Popover.', 'dotnote-for-acf' ),
				'type'         => 'true_false',
				'name'         => 'show_featured_image',
				'ui'           => 1,
			)
		);
	}

	/**
	 * What the "Post types" setting offers: the post types that can be linked
	 * and, marked as such, those already chosen that cannot be linked now.
	 * Without the latter, saving the field group while the plugin registering
	 * a type is off would drop that type, and an emptied setting allows all.
	 *
	 * @param mixed $setting The setting's current value.
	 * @return array<string, string> Labels, by post type.
	 */
	private static function post_type_choices( $setting ): array {
		$choices = Linked_Post::post_types();
		$uses    = array_count_values( $choices );

		foreach ( $choices as $name => $label ) {
			if ( $uses[ $label ] > 1 ) {
				$choices[ $name ] = "{$label} ({$name})";
			}
		}

		foreach ( Linked_Post::chosen_types( $setting ) as $name ) {
			/* translators: %s: name of a post type, such as "product". */
			$choices[ $name ] ??= sprintf( __( '%s (not available)', 'dotnote-for-acf' ), $name );
		}

		return $choices;
	}

	/**
	 * Renders the editor container. The editor script builds the image, the
	 * markers and the list of Hotspots inside it and keeps the hidden input,
	 * which holds the list as JSON, up to date. The value only has the IDs of
	 * Linked Posts: the container also carries the title and type of those the
	 * user can see, and the names of the post types the field allows.
	 *
	 * @param array $field The field being rendered.
	 */
	public function render_field( $field ): void {
		$hotspots = Hotspot_Value::normalize( $field['value'] ?? array() );

		printf(
			'<div class="dotnote-editor" data-linked-image-field="%1$s" data-linked-posts="%5$s" data-post-types="%6$s"><input type="hidden" class="dotnote-editor__value" name="%2$s" value="%3$s" /><p class="dotnote-editor__instructions">%4$s</p><p class="dotnote-editor__message" role="status"></p><div class="dotnote-editor__canvas" hidden></div><ol class="dotnote-editor__list"></ol></div>',
			esc_attr( $field['linked_image_field'] ?? '' ),
			esc_attr( $field['name'] ),
			esc_attr( Hotspot_Value::to_attribute_json( $hotspots ) ),
			esc_html__( 'Click the image to add a Hotspot. Drag a marker to move it, or select it and use the arrow keys (hold Shift for larger steps).', 'dotnote-for-acf' ),
			// Encoded, as esc_attr() would leave a title's own "&quot;" as it is.
			esc_attr( (string) wp_json_encode( (object) self::linked_posts( $hotspots ), JSON_HEX_AMP | JSON_HEX_QUOT ) ),
			esc_attr( (string) wp_json_encode( Linked_Post::allowed_types( $field['post_types'] ?? array() ) ) )
		);
	}

	/**
	 * What the editor shows of the Linked Posts the current user can see.
	 *
	 * @param array $hotspots Normalized Hotspots.
	 * @return array<int, array{title: string, type: string, post_type: string, linkable: bool}> By post ID.
	 */
	private static function linked_posts( array $hotspots ): array {
		$posts    = array();
		$post_ids = array_unique( Hotspot_Value::post_ids( $hotspots ) );
		Linked_Post::prime( $post_ids );

		foreach ( $post_ids as $post_id ) {
			$posts[ $post_id ] = Linked_Post::describe( $post_id );
		}

		return array_filter( $posts );
	}

	/**
	 * Enqueues the editor script and stylesheet on screens that show the field.
	 */
	public function input_admin_enqueue_scripts(): void {
		wp_enqueue_style(
			self::EDITOR_HANDLE,
			plugins_url( 'assets/css/editor.css', PLUGIN_FILE ),
			array( 'acf-input' ),
			VERSION
		);

		wp_enqueue_script(
			self::EDITOR_HANDLE,
			plugins_url( 'assets/js/editor.js', PLUGIN_FILE ),
			array( 'acf-input', 'wp-api-fetch' ),
			VERSION,
			true
		);

		wp_localize_script(
			self::EDITOR_HANDLE,
			'dotnoteEditor',
			array(
				'imageAlt'     => __( 'Image to place Hotspots on', 'dotnote-for-acf' ),
				/* translators: %d: position of the Hotspot in the list, starting at 1. */
				'hotspot'      => __( 'Hotspot %d', 'dotnote-for-acf' ),
				'label'        => __( 'Label', 'dotnote-for-acf' ),
				'description'  => __( 'Description', 'dotnote-for-acf' ),
				'link'         => __( 'Link', 'dotnote-for-acf' ),
				'linkNone'     => _x( 'None', 'no Link', 'dotnote-for-acf' ),
				'linkPost'     => __( 'Post', 'dotnote-for-acf' ),
				'linkUrl'      => __( 'URL', 'dotnote-for-acf' ),
				'postTypes'    => (object) Linked_Post::post_types(),
				'searchPosts'  => __( 'Search posts', 'dotnote-for-acf' ),
				'searchHelp'   => __( 'Type part of a title, then choose a post with the arrow keys and Enter, or click it.', 'dotnote-for-acf' ),
				'searching'    => __( 'Searching…', 'dotnote-for-acf' ),
				'searchFailed' => __( 'The search failed. Please try again.', 'dotnote-for-acf' ),
				'noPosts'      => __( 'No posts found.', 'dotnote-for-acf' ),
				'noPostTypes'  => __( 'This field allows no post type that is available. Ask the site builder to check its “Post types” setting.', 'dotnote-for-acf' ),
				/* translators: %s: number of posts in the list of search results. */
				'postsFound'   => __( 'Posts found: %s.', 'dotnote-for-acf' ),
				'noTitle'      => __( '(no title)', 'dotnote-for-acf' ),
				'hiddenPost'   => __( 'This post was deleted, or you are not allowed to see it.', 'dotnote-for-acf' ),
				'unlinkable'   => __( 'This post can no longer be linked: visitors see no link, and the next save removes it.', 'dotnote-for-acf' ),
				'notAllowed'   => __( 'This field does not allow links to this type of post: visitors see no link.', 'dotnote-for-acf' ),
				/* translators: %s: title of the Linked Post. */
				'postChosen'   => __( '%s chosen.', 'dotnote-for-acf' ),
				/* translators: %s: title of the Linked Post. */
				'removePost'   => __( 'Remove the Link to %s', 'dotnote-for-acf' ),
				'removeHidden' => __( 'Remove the Link to this post', 'dotnote-for-acf' ),
				'address'      => __( 'Address', 'dotnote-for-acf' ),
				'addressHelp'  => __( 'Starts with https://, http://, mailto: or tel:, or with / for a page of this site. Any other address is not saved.', 'dotnote-for-acf' ),
				'linkText'     => __( 'Link Text', 'dotnote-for-acf' ),
				'missingLabel' => __( 'This Hotspot needs a Label.', 'dotnote-for-acf' ),
				'up'           => __( 'Up', 'dotnote-for-acf' ),
				'down'         => __( 'Down', 'dotnote-for-acf' ),
				'removeText'   => __( 'Remove', 'dotnote-for-acf' ),
				/* translators: %s: name of the Hotspot, such as "Hotspot 1: Lamp". */
				'moveUp'       => __( 'Move %s up', 'dotnote-for-acf' ),
				/* translators: %s: name of the Hotspot, such as "Hotspot 1: Lamp". */
				'moveDown'     => __( 'Move %s down', 'dotnote-for-acf' ),
				/* translators: %s: name of the Hotspot, such as "Hotspot 1: Lamp". */
				'remove'       => __( 'Remove %s', 'dotnote-for-acf' ),
				/* translators: 1: name of the Hotspot, such as "Hotspot 1: Lamp"; 2: distance from the image's left edge, such as "51%"; 3: distance from its top edge. */
				'position'     => __( '%1$s, %2$s across, %3$s down', 'dotnote-for-acf' ),
				/* translators: 1: name the Hotspot had before it moved, such as "Hotspot 3: Lamp"; 2: its new place in the list; 3: number of Hotspots. */
				'reordered'    => __( '%1$s moved to position %2$s of %3$s.', 'dotnote-for-acf' ),
				/* translators: %s: name of the removed Hotspot, such as "Hotspot 1: Lamp". */
				'removed'      => __( '%s removed.', 'dotnote-for-acf' ),
				/* translators: %s: label of the Linked Image Field, such as "Photo". */
				'noImage'      => __( 'No image chosen yet. Choose an image in the “%s” field to place Hotspots on it.', 'dotnote-for-acf' ),
				'notFound'     => __( 'Linked Image Field not found. Ask the site builder to check which image field this Hotspot Field is linked to.', 'dotnote-for-acf' ),
			)
		);
	}

	/**
	 * Blocks the save when the content is invalid: a Hotspot without a Label
	 * (the message names its row, numbered from 1 as in the editor), or a
	 * required Hotspot Field without Hotspots.
	 *
	 * Like every value ACF validates, it arrives slashed, as WordPress slashes
	 * form data; except the values of an ACF block, which ACF validates as
	 * stored in the block.
	 *
	 * @param bool|string $valid Whether the value is valid so far, or an error message.
	 * @param mixed       $value Submitted value: a list, or its JSON encoding.
	 * @param array       $field The field.
	 * @param string      $input Name of the field's input.
	 * @return bool|string True when valid, otherwise the error message.
	 */
	public function validate_value( $valid, $value, $field, $input ) {
		if ( is_string( $valid ) ) {
			return $valid;
		}

		$hotspots = Hotspot_Value::normalize( self::is_block( $input ) ? $value : self::unslash( $value ) );

		if ( ! $hotspots ) {
			if ( empty( $field['required'] ) ) {
				return $valid;
			}

			$field_label = trim( (string) ( $field['label'] ?? '' ) );

			if ( '' === $field_label ) {
				return __( 'Add at least one Hotspot.', 'dotnote-for-acf' );
			}

			return sprintf(
				/* translators: %s: label of the Hotspot Field. */
				__( 'Add at least one Hotspot to %s.', 'dotnote-for-acf' ),
				$field_label
			);
		}

		$without_label = array();
		foreach ( $hotspots as $index => $hotspot ) {
			if ( '' === $hotspot['label'] ) {
				$without_label[] = (string) ( $index + 1 );
			}
		}

		if ( ! $without_label ) {
			return $valid;
		}

		return sprintf(
			/* translators: %s: number of the Hotspot in the list, or a list of numbers, such as "1, 3, and 4". */
			_n( 'Hotspot %s needs a Label.', 'Hotspots %s need a Label.', count( $without_label ), 'dotnote-for-acf' ),
			wp_sprintf( '%l', $without_label )
		);
	}

	/**
	 * Normalizes the value before ACF stores it.
	 *
	 * Like every value ACF saves, it arrives slashed (as WordPress slashes form
	 * data) and update_metadata() unslashes it again, so it is unslashed before
	 * normalizing and the result is slashed for storage. A JSON string passed
	 * to update_field() may be slashed like form data
	 * (wp_slash( wp_json_encode( $hotspots ) )) or not; a list needs no
	 * slashing unless its text contains backslashes, as with ACF's own fields.
	 *
	 * The values of an ACF block are the exception: ACF hands them over as
	 * stored in the block and keeps what this returns as it is, so they are
	 * neither unslashed nor slashed. The values of a block that stores them in
	 * post meta (`usePostMeta`) are saved under the post's ID, and slashed: see
	 * slash_post_meta_block_values().
	 *
	 * @param mixed      $value   Submitted value: a list, or its JSON encoding.
	 * @param int|string $post_id Post ID.
	 * @param array      $field   The field.
	 * @return array The canonical list of Hotspots; slashed, except for a block.
	 */
	public function update_value( $value, $post_id, $field ): array {
		if ( self::is_block( $post_id ) ) {
			return Hotspot_Value::to_store( $value );
		}

		return wp_slash( Hotspot_Value::to_store( self::unslash( $value ) ) );
	}

	/**
	 * Slashes the Hotspots of a block that stores its values in post meta
	 * (`usePostMeta`), as WordPress slashes form data.
	 *
	 * ACF saves these values like a submitted form, but reads them from the
	 * block, where they are not slashed. Since ACF 6.8.13.1 it unslashes them
	 * all the same when the user has no `unfiltered_html`, before any filter
	 * of the field runs: JSON with a quote in a Label or Description then lost
	 * every Hotspot, and a Description its line breaks. ACF keeps the values
	 * in its `block-meta-values` store until the post is saved, and this
	 * filter runs right after it put them there.
	 *
	 * @param mixed $attributes The block's attributes, without its values.
	 * @return mixed The attributes, unchanged.
	 */
	public static function slash_post_meta_block_values( $attributes ) {
		$block_id = is_array( $attributes ) ? ( $attributes['id'] ?? '' ) : '';
		$store    = acf_get_store( 'block-meta-values' );

		if ( ! is_string( $block_id ) || '' === $block_id || ! $store || ! $store->has( $block_id ) ) {
			return $attributes;
		}

		$values = $store->get( $block_id );

		if ( is_array( $values ) ) {
			$fields = acf_get_block_fields( $attributes );
			$keys   = self::hotspot_field_keys( $fields );

			// ACF also takes a block's values by field name.
			foreach ( $fields as $field ) {
				if ( in_array( $field['key'], $keys, true ) ) {
					$keys[] = $field['name'];
				}
			}

			$store->set( $block_id, self::slash_values( $values, $keys ) );
		}

		return $attributes;
	}

	/**
	 * The keys of the Hotspot Fields among some fields, at any depth: in
	 * groups, repeaters, clones and flexible content layouts.
	 *
	 * @param array $fields Fields.
	 * @return string[] Field keys.
	 */
	private static function hotspot_field_keys( array $fields ): array {
		$keys = array();

		foreach ( $fields as $field ) {
			if ( 'dotnote_hotspot' === ( $field['type'] ?? '' ) ) {
				$keys[] = $field['key'];
			}

			foreach ( array( 'sub_fields', 'layouts' ) as $children ) {
				if ( ! empty( $field[ $children ] ) && is_array( $field[ $children ] ) ) {
					$keys = array_merge( $keys, self::hotspot_field_keys( $field[ $children ] ) );
				}
			}
		}

		return $keys;
	}

	/**
	 * Slashes the values of Hotspot Fields among a block's values. A list
	 * becomes JSON first: unslash() can tell whether JSON is slashed. Values
	 * that are slashed already stay as they are, as WordPress can filter the
	 * same content more than once before the post is saved.
	 *
	 * @param array    $values Values, by field key or name; rows and groups hold more.
	 * @param string[] $keys   Keys and names of the Hotspot Fields.
	 * @return array The values.
	 */
	private static function slash_values( array $values, array $keys ): array {
		foreach ( $values as $key => $value ) {
			if ( in_array( (string) $key, $keys, true ) ) {
				$json = is_array( $value ) ? wp_json_encode( $value ) : $value;

				if ( is_string( $json ) && is_array( json_decode( $json, true ) ) ) {
					$values[ $key ] = wp_slash( $json );
				}
			} elseif ( is_array( $value ) ) {
				$values[ $key ] = self::slash_values( $value, $keys );
			}
		}

		return $values;
	}

	/**
	 * Unslashes a submitted value, until it is JSON if it is a string.
	 *
	 * Form data arrives slashed, but update_field() also takes JSON that is
	 * not, which unslashing would break wherever a Label or Description holds
	 * a quote. Slashed JSON with any text in it is never valid JSON (`{\"` is
	 * a syntax error), so JSON that decodes as it is was not slashed. JSON
	 * slashed twice is what slash_post_meta_block_values() would lead to if
	 * ACF came to slash the values of a block itself.
	 *
	 * @param mixed $value Submitted value: a list, or its JSON encoding.
	 * @return mixed The value unslashed.
	 */
	private static function unslash( $value ) {
		if ( is_string( $value ) && is_array( json_decode( $value, true ) ) ) {
			return $value;
		}

		$value = wp_unslash( $value );

		return is_string( $value ) && ! is_array( json_decode( $value, true ) ) ? wp_unslash( $value ) : $value;
	}

	/**
	 * Whether ACF is saving or validating the values of an ACF block, which
	 * it names after the block: a post ID such as `block_…`, an input name
	 * such as `acf-block_…[field_…]`.
	 *
	 * @param mixed $id ACF post ID or input name.
	 */
	private static function is_block( $id ): bool {
		return is_string( $id ) && ( str_starts_with( $id, 'block_' ) || str_starts_with( $id, 'acf-block_' ) );
	}

	/**
	 * Returns the stored value as the canonical list of Hotspots, with Links
	 * resolved: a Linked Post has its current permalink, and is no Link when
	 * visitors cannot see it or the field's "Post types" setting does not
	 * allow its type. With "Show featured image in Popover" on, it also has
	 * its featured image, when it has one visitors may see.
	 *
	 * @param mixed      $value   Stored value.
	 * @param int|string $post_id Post ID.
	 * @param array      $field   The field.
	 * @return array The canonical list of Hotspots; empty when there are none.
	 */
	public function format_value( $value, $post_id, $field ): array {
		return Hotspot_Value::resolve( $value, Linked_Post::allowed_types( $field['post_types'] ?? array() ), ! empty( $field['show_featured_image'] ) );
	}

	/**
	 * Returns the stored value for the REST API, which by default gives values
	 * as stored: without the Links to posts the current user cannot see, as
	 * their IDs would reach every visitor.
	 *
	 * @param mixed      $value   Stored value.
	 * @param int|string $post_id Post ID.
	 * @param array      $field   The field.
	 * @return mixed The list of Hotspots; a value that is no list as it is.
	 */
	public function format_value_for_rest( $value, $post_id, array $field ) {
		return is_array( $value ) ? Hotspot_Value::visible_to_user( $value ) : $value;
	}
}
