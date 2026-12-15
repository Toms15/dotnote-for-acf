<?php
/**
 * Linked Post: the post a Hotspot's Link points to.
 *
 * @package Dotnote
 */

namespace Dotnote;

defined( 'ABSPATH' ) || exit;

/**
 * Decides which posts a Hotspot can link to and who may learn about them:
 * visitors reach a Linked Post only while it is publicly viewable, and the
 * editor names one only to a user who can see it.
 */
final class Linked_Post {

	/**
	 * The post types a Hotspot can link to: the public ones the REST API's
	 * post search finds, which leaves out attachments, as long as their posts
	 * have a page to visit.
	 *
	 * @return array<string, string> Singular labels, by post type; the key of
	 *                               a name that is all digits is an integer.
	 */
	public static function post_types(): array {
		$types = get_post_types(
			array(
				'public'       => true,
				'show_in_rest' => true,
			),
			'objects'
		);
		unset( $types['attachment'] );

		return array_map(
			static fn ( \WP_Post_Type $type ): string => (string) $type->labels->singular_name,
			array_filter( $types, 'is_post_type_viewable' )
		);
	}

	/**
	 * The post types a Hotspot Field's "Post types" setting names, whether
	 * they can be linked now or not.
	 *
	 * @param mixed $setting The setting: a list, one post type, or nothing.
	 * @return list<string> Post types; none when the setting is empty.
	 */
	public static function chosen_types( $setting ): array {
		$names = array_map( 'strval', array_filter( (array) $setting, 'is_scalar' ) );

		return array_values( array_unique( array_filter( $names, static fn ( string $name ): bool => '' !== $name ) ) );
	}

	/**
	 * The post types a Hotspot Field lets its Hotspots link to: of those that
	 * can be linked, the ones its "Post types" setting names, or all when it
	 * is empty. A setting that only names types that cannot be linked now (the
	 * plugin registering them is off, say) allows none: it is not empty.
	 *
	 * @param mixed $setting The setting, as chosen_types() takes it.
	 * @return list<string> Post types.
	 */
	public static function allowed_types( $setting ): array {
		// PHP turns a name that is all digits into an integer as an array key.
		$types  = array_map( 'strval', array_keys( self::post_types() ) );
		$chosen = self::chosen_types( $setting );

		return $chosen ? array_values( array_intersect( $types, $chosen ) ) : $types;
	}

	/**
	 * Loads posts, with the terms permalinks may need, in as many queries as
	 * one takes. To call before looking at each of several posts. A deleted
	 * post still costs a query each time it is looked at, as WordPress does
	 * not remember that it is missing: so terms are only for posts that were
	 * found, as loading them looks at each post.
	 *
	 * @param int[] $post_ids Post IDs.
	 */
	public static function prime( array $post_ids ): void {
		$post_ids = array_unique( $post_ids );
		_prime_post_caches( $post_ids, false, false );

		$found = array_filter( $post_ids, static fn ( int $post_id ): bool => false !== wp_cache_get( $post_id, 'posts' ) );
		_prime_post_caches( $found, true, false );
	}

	/**
	 * Whether a Link to a post may be stored: not when the post is of a type
	 * that cannot be linked. A post that does not exist (an import may bring
	 * it later), or whose type is not registered now, gets the benefit of the
	 * doubt, as url() checks again.
	 *
	 * @param int $post_id Post ID.
	 */
	public static function may_be_stored( int $post_id ): bool {
		$type = get_post_type( $post_id );

		return false === $type || ! post_type_exists( $type ) || isset( self::post_types()[ $type ] );
	}

	/**
	 * The current permalink of a post, for visitors.
	 *
	 * @param int           $post_id Post ID.
	 * @param string[]|null $types   Post types allowed_types() gave; null for
	 *                               every type that can be linked.
	 * @return string|null Permalink, or null when the post is gone, is not
	 *                     publicly viewable or is not of an allowed type.
	 */
	public static function url( int $post_id, ?array $types = null ): ?string {
		if ( ! in_array( get_post_type( $post_id ), $types ?? self::allowed_types( null ), true ) || ! is_post_publicly_viewable( $post_id ) ) {
			return null;
		}

		$url = get_permalink( $post_id );

		return is_string( $url ) && '' !== $url ? $url : null;
	}

	/**
	 * The featured images of posts that visitors may see: those of images
	 * that are publicly viewable themselves. WordPress gives a media item the
	 * status of the post it was uploaded to, so an image is left out when it
	 * is private, trashed or deleted, or when that post is not publicly
	 * viewable. To call only for posts whose Link resolved, as visitors must
	 * not learn anything about the others.
	 *
	 * Costs as many queries for many posts as for one: the posts' meta, the
	 * images and their meta, and the posts they were uploaded to that are not
	 * loaded yet.
	 *
	 * @param int[] $post_ids Post IDs.
	 * @return array<int, int> Attachment IDs, by post ID; posts without such
	 *                         an image are left out.
	 */
	public static function featured_images( array $post_ids ): array {
		$post_ids = array_unique( $post_ids );
		if ( ! $post_ids ) {
			return array();
		}

		update_meta_cache( 'post', $post_ids );

		$images = array_filter( array_map( static fn ( int $post_id ): int => (int) get_post_thumbnail_id( $post_id ), array_combine( $post_ids, $post_ids ) ) );
		_prime_post_caches( array_unique( $images ), false, true );

		// The posts the images were uploaded to decide whether they can be seen.
		$parents = array_filter( array_map( static fn ( int $image_id ): int => (int) get_post_field( 'post_parent', $image_id ), $images ) );
		_prime_post_caches( array_unique( $parents ), false, true );

		return array_filter(
			$images,
			static fn ( int $image_id ): bool => wp_attachment_is_image( $image_id ) && is_post_publicly_viewable( $image_id )
		);
	}

	/**
	 * Whether the current user may learn about a post: anyone about a
	 * publicly viewable one, otherwise who can read it.
	 *
	 * @param int $post_id Post ID.
	 */
	public static function is_visible_to_user( int $post_id ): bool {
		// Looked up once: each look at a deleted post is a query.
		$post = get_post( $post_id );
		if ( null === $post ) {
			return false;
		}

		if ( is_post_publicly_viewable( $post ) ) {
			return true;
		}

		// WordPress cannot tell who may read a post whose type or status is
		// not registered.
		return post_type_exists( $post->post_type )
			&& null !== get_post_status_object( (string) get_post_status( $post ) )
			&& current_user_can( 'read_post', $post_id );
	}

	/**
	 * What the editor shows of a post.
	 *
	 * @param int $post_id Post ID.
	 * @return array{title: string, type: string, post_type: string, linkable: bool}|null
	 *         Title, as plain text, post type label and name, and whether posts
	 *         of that type can be linked in any field; null when the current user cannot see it.
	 */
	public static function describe( int $post_id ): ?array {
		if ( ! self::is_visible_to_user( $post_id ) ) {
			return null;
		}

		$post_type = (string) get_post_type( $post_id );
		$type      = get_post_type_object( $post_type );

		return array(
			'title'     => trim( html_entity_decode( wp_strip_all_tags( get_the_title( $post_id ) ), ENT_QUOTES | ENT_HTML5, 'UTF-8' ) ),
			'type'      => null !== $type ? (string) $type->labels->singular_name : '',
			'post_type' => $post_type,
			'linkable'  => self::may_be_stored( $post_id ),
		);
	}
}
