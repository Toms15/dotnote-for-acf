import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type Locator, type Page } from '@playwright/test';
import { expect, loadedImage, openEditor, test, wp, wpEval, type Hotspot } from './helpers';

/**
 * Takes the WordPress.org screenshots, one per caption in readme.txt's
 * `== Screenshots ==` section, named `screenshot-<n>.png` as WordPress.org
 * expects. `npm run screenshots` writes them to `.wordpress-org/`, the
 * folder deployed to the plugin's SVN assets; a plain test run writes them
 * to `test-results/` so it leaves the committed ones alone.
 */
const root = join( __dirname, '..', '..' );
const outputDir = join( root, process.env.HOTSPOT_FIELD_SCREENSHOTS_DIR ?? 'test-results/wordpress-org' );

/** The captions of readme.txt's Screenshots section, in order. */
function captions(): string[] {
	const readme = readFileSync( join( root, 'readme.txt' ), 'utf8' );
	const section = readme.match( /^== Screenshots ==\n([\s\S]*?)(?=^== )/m );
	return section ? [ ...section[ 1 ].matchAll( /^(\d+)\. (.+)$/gm ) ].map( ( match ) => match[ 2 ] ) : [];
}

const hotspots: Hotspot[] = [
	{ x: 25, y: 37.5, label: 'Sun', description: 'Low in the evening sky,\njust before it sets.' },
	{ x: 72.5, y: 71, label: 'Meadow', description: 'A field of wild grass and clover.' },
	{ x: 80, y: 15, label: 'Sky', description: 'Clear blue, turning orange at the horizon.' },
];

const suffix = Date.now();
const fieldGroupKey = `group_e2e_screenshots_${ suffix }`;
const imageFieldKey = `field_e2e_screenshots_photo_${ suffix }`;
const hotspotFieldKey = `field_e2e_screenshots_hotspots_${ suffix }`;

let fieldGroupId: number;
let postId: number;
let pageId: number;
let imageId: number;

test.use( { viewport: { width: 1280, height: 900 } } );

test.beforeAll( () => {
	imageId = Number( wp( 'media', 'import', 'wp-content/plugins/hotspot-field-for-acf/tests/fixtures/hotspot-photo.jpg', '--alt=An evening landscape', '--porcelain' ) );
	postId = Number( wp( 'post', 'create', '--post_type=post', '--post_status=publish', '--post_author=1', '--post_title=An evening landscape', '--porcelain' ) );
	// The field group shows on this post only, leaving other specs' posts alone.
	fieldGroupId = wpEval< number >( `
		$result = acf_import_field_group( array(
			'key'      => '${ fieldGroupKey }',
			'title'    => 'Points of interest',
			'fields'   => array(
				array( 'key' => '${ imageFieldKey }', 'label' => 'Photo', 'name' => 'screenshot_photo', 'type' => 'image', 'return_format' => 'id', 'preview_size' => 'thumbnail' ),
				array( 'key' => '${ hotspotFieldKey }', 'label' => 'Hotspots', 'name' => 'screenshot_hotspots', 'type' => 'hotspot', 'linked_image_field' => 'screenshot_photo' ),
			),
			'location' => array( array( array( 'param' => 'post', 'operator' => '==', 'value' => '${ postId }' ) ) ),
		) )['ID'];
	` );
	wpEval( `
		update_field( '${ imageFieldKey }', ${ imageId }, ${ postId } );
		$result = update_field( '${ hotspotFieldKey }', json_decode( '${ JSON.stringify( hotspots ) }', true ), ${ postId } );
	` );
	pageId = Number(
		wp( 'post', 'create', '--post_type=page', '--post_status=publish', '--post_title=An evening landscape', `--post_content=[hotspot_field name="screenshot_hotspots" post_id="${ postId }"]`, '--porcelain' )
	);
	mkdirSync( outputDir, { recursive: true } );
} );

test.afterAll( () => {
	// Screenshot 1 opens the meta box pane to its full height, a preference
	// WordPress saves for the user: drop it, or the other specs' block
	// editor would show no content.
	wpEval( `
		$preferences = get_user_meta( 1, $GLOBALS['wpdb']->get_blog_prefix() . 'persisted_preferences', true );
		if ( is_array( $preferences ) && isset( $preferences['core/edit-post']['metaBoxesMainOpenHeight'] ) ) {
			unset( $preferences['core/edit-post']['metaBoxesMainOpenHeight'] );
			update_user_meta( 1, $GLOBALS['wpdb']->get_blog_prefix() . 'persisted_preferences', $preferences );
		}
		$result = true;
	` );
	wpEval( `
		if ( ${ fieldGroupId || 0 } ) { acf_delete_field_group( ${ fieldGroupId || 0 } ); }
		wp_delete_post( ${ postId || 0 }, true );
		wp_delete_post( ${ pageId || 0 }, true );
		wp_delete_attachment( ${ imageId || 0 }, true );
		$result = true;
	` );
} );

/**
 * Saves a screenshot of a region of the page, with some room around it.
 *
 * @param page     Playwright page.
 * @param number   Screenshot number, from 1.
 * @param elements Elements the screenshot must show.
 */
async function shoot( page: Page, number: number, ...elements: Locator[] ): Promise< void > {
	const boxes = await Promise.all( elements.map( ( element ) => element.boundingBox() ) );
	expect( boxes.every( Boolean ), 'every element to show is visible' ).toBe( true );

	const margin = 16;
	const left = Math.max( 0, Math.min( ...boxes.map( ( box ) => box!.x ) ) - margin );
	const top = Math.max( 0, Math.min( ...boxes.map( ( box ) => box!.y ) ) - margin );
	const right = Math.max( ...boxes.map( ( box ) => box!.x + box!.width ) ) + margin;
	const bottom = Math.max( ...boxes.map( ( box ) => box!.y + box!.height ) ) + margin;

	await page.screenshot( {
		path: join( outputDir, `screenshot-${ number }.png` ),
		clip: { x: left, y: top, width: right - left, height: bottom - top },
		animations: 'disabled',
		caret: 'hide',
	} );
}

test.describe( 'WordPress.org screenshots', () => {
	test( 'readme.txt describes the three screenshots this spec takes', () => {
		expect( captions() ).toHaveLength( 3 );
	} );

	test( 'screenshot 1: placing Hotspots in the editor', async ( { page } ) => {
		// A tall window, with the meta box pane (where ACF's fields show)
		// opened to its full height, shows the whole Hotspot Field at once.
		await page.setViewportSize( { width: 1100, height: 2200 } );
		await openEditor( page, postId );
		await page.evaluate( () => ( window as any ).wp.data.dispatch( 'core/preferences' ).set( 'core/edit-post', 'metaBoxesMainOpenHeight', 100000 ) );
		const field = page.locator( '.acf-field-hotspot' );
		await loadedImage( field );
		await expect( field.getByRole( 'listitem' ) ).toHaveCount( hotspots.length );

		// Select a Hotspot, as an editor about to move it would.
		const marker = field.getByRole( 'button', { name: 'Hotspot 2: Meadow', exact: true } );
		await marker.click();
		await expect( marker ).toHaveAttribute( 'aria-current', 'true' );
		await page.mouse.move( 0, 0 );

		await shoot( page, 1, field );
	} );

	test( 'screenshot 2: a visitor opens a Hotspot', async ( { page } ) => {
		await page.goto( `/?page_id=${ pageId }` );
		const wrapper = page.locator( '.hotspot-field' );
		await expect.poll( () => wrapper.locator( 'img' ).evaluate( ( img: HTMLImageElement ) => img.complete && img.naturalWidth > 0 ) ).toBe( true );

		const button = page.getByRole( 'button', { name: 'Sun' } );
		await button.click();
		const popover = page.locator( '.hotspot-field__popover:popover-open' );
		await expect( popover ).toContainText( 'Low in the evening sky' );
		await page.mouse.move( 0, 0 );

		await shoot( page, 2, wrapper, popover );
	} );

	test( 'screenshot 3: the Hotspot Field’s settings', async ( { page } ) => {
		await page.goto( `/wp-admin/post.php?post=${ fieldGroupId }&action=edit` );
		const fieldObject = page.locator( '.acf-field-object', { has: page.locator( `[data-key="${ hotspotFieldKey }"]` ) } ).or( page.locator( `.acf-field-object[data-key="${ hotspotFieldKey }"]` ) ).first();
		await fieldObject.locator( '.edit-field' ).first().click();

		const linkedImageField = fieldObject.getByLabel( 'Linked Image Field' );
		await expect( linkedImageField ).toHaveValue( 'screenshot_photo' );
		await fieldObject.scrollIntoViewIfNeeded();

		await shoot( page, 3, fieldObject );
	} );
} );
