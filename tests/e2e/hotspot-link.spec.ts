import { type Locator, type Page } from '@playwright/test';
import { expect, test, clickAt, loadedImage, openEditor, save, wp, wpEval, type Hotspot } from './helpers';

const suffix = Date.now();
const fieldGroupKey = `group_e2e_link_${ suffix }`;
const imageFieldKey = `field_e2e_link_photo_${ suffix }`;
const hotspotFieldKey = `field_e2e_link_hotspots_${ suffix }`;
const roomsFieldKey = `field_e2e_link_rooms_${ suffix }`;

const posts: number[] = [];
let imageId: number;
let targetId: number;

/**
 * Creates a published post with the test image and Hotspots, stored as they
 * are (as by an earlier version of the plugin).
 *
 * @param hotspots Hotspots to store.
 * @return Post ID.
 */
function createPost( hotspots: Array< Partial< Hotspot > > ): number {
	const payload = Buffer.from( JSON.stringify( hotspots.map( ( hotspot ) => ( { label: '', description: '', ...hotspot } ) ) ) ).toString( 'base64' );
	const postId = wpEval< number >( `
		$post_id = wp_insert_post( array( 'post_type' => 'post', 'post_status' => 'publish', 'post_author' => 1, 'post_title' => 'Link e2e ${ suffix }' ) );
		update_field( '${ imageFieldKey }', ${ imageId }, $post_id );
		update_field( '${ hotspotFieldKey }', array(), $post_id );
		update_post_meta( $post_id, 'link_hotspots', wp_slash( json_decode( base64_decode( '${ payload }' ), true ) ) );
		$result = $post_id;
	` );
	posts.push( postId );
	return postId;
}

/**
 * The Links saved on a post, in Hotspot order, as a theme developer reads
 * them.
 *
 * @param postId Post ID.
 */
function savedLinks( postId: number ): Array< Hotspot[ 'link' ] > {
	return wpEval< Hotspot[] >( `$result = get_field( 'link_hotspots', ${ postId } );` ).map( ( { link } ) => link );
}

/**
 * The Link controls of a row.
 *
 * @param row List row.
 */
function linkControls( row: Locator ): { type: Locator; address: Locator; text: Locator } {
	return {
		type: row.getByRole( 'combobox', { name: 'Link', exact: true } ),
		address: row.getByRole( 'textbox', { name: 'Address', exact: true } ),
		text: row.getByRole( 'textbox', { name: 'Link Text', exact: true } ),
	};
}

test.beforeAll( () => {
	wpEval( `
		$result = acf_import_field_group( array(
			'key'      => '${ fieldGroupKey }',
			'title'    => 'Hotspot Link e2e ${ suffix }',
			'fields'   => array(
				array( 'key' => '${ imageFieldKey }', 'label' => 'Photo', 'name' => 'link_photo', 'type' => 'image', 'return_format' => 'id' ),
				array( 'key' => '${ hotspotFieldKey }', 'label' => 'Hotspots', 'name' => 'link_hotspots', 'type' => 'dotnote_hotspot', 'linked_image_field' => 'link_photo' ),
				array( 'key' => '${ roomsFieldKey }', 'label' => 'Rooms', 'name' => 'link_rooms', 'type' => 'repeater', 'layout' => 'block', 'sub_fields' => array(
					array( 'key' => '${ roomsFieldKey }_hotspots', 'label' => 'Room Hotspots', 'name' => 'room_hotspots', 'type' => 'dotnote_hotspot', 'linked_image_field' => 'link_photo' ),
				) ),
			),
			'location' => array( array( array( 'param' => 'post_type', 'operator' => '==', 'value' => 'post' ) ) ),
		) )['ID'];
	` );
	imageId = Number( wp( 'media', 'import', 'wp-content/plugins/dotnote-for-acf/tests/fixtures/hotspot-photo.jpg', '--alt=A living room', '--porcelain' ) );
	targetId = Number( wp( 'post', 'create', '--post_type=page', '--post_status=publish', `--post_title=Link target e2e ${ suffix }`, '--porcelain' ) );
} );

test.afterAll( () => {
	wpEval( `
		$group = acf_get_field_group( '${ fieldGroupKey }' );
		if ( $group ) { acf_delete_field_group( $group['ID'] ); }
		foreach ( array( ${ [ targetId || 0, ...posts ].join( ', ' ) } ) as $id ) { wp_delete_post( $id, true ); }
		wp_delete_attachment( ${ imageId || 0 }, true );
		$result = true;
	` );
} );

test.describe( 'A Hotspot’s Link in the editor', () => {
	// Tall enough for the block editor's meta box pane to show the whole field.
	test.use( { viewport: { width: 1280, height: 1600 } } );

	/**
	 * Opens a post in the editor and returns its top-level Hotspot Field.
	 *
	 * @param page   Playwright page.
	 * @param postId Post ID.
	 */
	async function openField( page: Page, postId: number ): Promise< Locator > {
		await openEditor( page, postId );
		const field = page.locator( `.acf-field[data-key="${ hotspotFieldKey }"]` );
		await loadedImage( field );
		return field;
	}

	test( 'an editor links Hotspots to a URL with the keyboard, saves, reopens and removes a Link', async ( { page } ) => {
		const postId = createPost( [ { x: 20, y: 20, label: 'Stored by 1.0' } ] );
		let field = await openField( page, postId );
		const rows = () => field.getByRole( 'listitem' );

		// None for a Hotspot saved by 1.0 and for a new one.
		await clickAt( await loadedImage( field ), 0.6, 0.6 );
		await expect( rows() ).toHaveCount( 2 );
		await page.keyboard.type( 'New' );
		for ( const index of [ 0, 1 ] ) {
			const { type, address, text } = linkControls( rows().nth( index ) );
			await expect( type.locator( 'option:checked' ) ).toHaveText( 'None' );
			await expect( type.locator( 'option' ) ).toHaveText( [ 'None', 'URL' ] );
			await expect( address ).toBeHidden();
			await expect( text ).toBeHidden();
		}

		// With the keyboard alone: from the Label, through the Description, to
		// the Link, its address and its Link Text.
		for ( const [ index, url, words ] of [ [ 1, 'https://example.org/?a=1&b=2', 'See "it"' ], [ 0, '/about', '' ] ] as const ) {
			const { type, address, text } = linkControls( rows().nth( index ) );
			await rows().nth( index ).getByLabel( 'Label' ).focus();
			await page.keyboard.press( 'Tab' );
			await page.keyboard.press( 'Tab' );
			await expect( type ).toBeFocused();
			await page.keyboard.type( 'U' );
			await expect( type.locator( 'option:checked' ) ).toHaveText( 'URL' );
			await expect( address ).toBeVisible();
			await expect( address ).toHaveAccessibleDescription( /https:\/\/.*mailto:.*tel:/ );
			await page.keyboard.press( 'Tab' );
			await expect( address ).toBeFocused();
			await page.keyboard.type( url );
			await page.keyboard.press( 'Tab' );
			await expect( text ).toBeFocused();
			await page.keyboard.type( words );
		}

		// Links follow their Hotspots when the list is reordered.
		await field.getByRole( 'button', { name: 'Move Hotspot 2: New up', exact: true } ).click();
		await expect( linkControls( rows().nth( 0 ) ).address ).toHaveValue( 'https://example.org/?a=1&b=2' );

		await save( page );
		const links = [
			{ type: 'url', url: 'https://example.org/?a=1&b=2', text: 'See "it"' },
			{ type: 'url', url: '/about', text: '' },
		];
		expect( savedLinks( postId ) ).toEqual( links );

		field = await openField( page, postId );
		for ( const [ index, { url, text } ] of links.entries() ) {
			const controls = linkControls( rows().nth( index ) );
			await expect( controls.type ).toHaveValue( 'url' );
			await expect( controls.address ).toHaveValue( url );
			await expect( controls.text ).toHaveValue( text );
		}

		// None discards the address, once saved.
		const { type, address, text } = linkControls( rows().nth( 0 ) );
		await type.selectOption( 'None' );
		await expect( address ).toBeHidden();
		await expect( text ).toBeHidden();

		// Until then, choosing URL again brings them back.
		await type.selectOption( 'URL' );
		await expect( address ).toHaveValue( links[ 0 ].url );
		await expect( text ).toHaveValue( links[ 0 ].text );
		await type.selectOption( 'None' );
		await save( page );
		expect( savedLinks( postId ) ).toEqual( [ null, links[ 1 ] ] );

		field = await openField( page, postId );
		await expect( linkControls( rows().nth( 0 ) ).type.locator( 'option:checked' ) ).toHaveText( 'None' );
		await linkControls( rows().nth( 0 ) ).type.selectOption( 'URL' );
		await expect( linkControls( rows().nth( 0 ) ).address ).toHaveValue( '' );
	} );

	test( 'a half-done or disallowed address saves as no Link, without an error', async ( { page } ) => {
		const postId = createPost( [
			{ x: 20, y: 20, label: 'Empty' },
			{ x: 50, y: 50, label: 'Script' },
			{ x: 80, y: 80, label: 'Mail' },
		] );
		const field = await openField( page, postId );
		const rows = field.getByRole( 'listitem' );

		for ( const [ index, url ] of [ '', 'javascript:alert(1)', 'mailto:shop@example.org' ].entries() ) {
			const { type, address, text } = linkControls( rows.nth( index ) );
			await type.selectOption( 'URL' );
			await address.fill( url );
			await text.fill( 'Go' );
		}

		await save( page );
		await expect( page.getByText( /Validation failed/ ) ).toHaveCount( 0 );
		expect( savedLinks( postId ) ).toEqual( [ null, null, { type: 'url', url: 'mailto:shop@example.org', text: 'Go' } ] );
	} );

	test( 'a Link in a repeater row is saved and shown again', async ( { page } ) => {
		const postId = createPost( [] );
		wpEval( `$result = update_field( '${ roomsFieldKey }', array( array( '${ roomsFieldKey }_hotspots' => array( array( 'x' => 10, 'y' => 10, 'label' => 'Bed' ) ) ) ), ${ postId } );` );

		await openEditor( page, postId );
		const row = page.locator( `.acf-row:not(.acf-clone) .acf-field[data-key="${ roomsFieldKey }_hotspots"]` ).getByRole( 'listitem' );
		await expect( row ).toHaveCount( 1 );
		await linkControls( row ).type.selectOption( 'URL' );
		await linkControls( row ).address.fill( '/beds' );
		await linkControls( row ).text.fill( 'Beds' );
		await save( page );

		expect( wpEval( `$result = get_field( 'link_rooms', ${ postId } )[0]['room_hotspots'][0]['link'];` ) ).toEqual( { type: 'url', url: '/beds', text: 'Beds' } );
		await openEditor( page, postId );
		await expect( linkControls( row ).address ).toHaveValue( '/beds' );
	} );
} );

test.describe( 'A Hotspot’s Link in the Popover', () => {
	test( 'visitors follow the link from the open Popover, and dotnote:open carries the Link', async ( { page } ) => {
		const links: Array< Hotspot[ 'link' ] > = [ { type: 'url', url: `/?page_id=${ targetId }`, text: 'About the lamp' }, { type: 'url', url: 'https://example.org/?a=1&b=2', text: '' }, null ];
		const postId = createPost( [
			{ x: 30, y: 30, label: 'Lamp', link: links[ 0 ] },
			{ x: 50, y: 50, label: 'Chair', link: links[ 1 ] },
			{ x: 70, y: 70, label: 'Rug' },
		] );
		const pageId = Number( wp( 'post', 'create', '--post_type=page', '--post_status=publish', `--post_title=Link e2e ${ suffix }`, `--post_content=[dotnote name="link_hotspots" post_id="${ postId }"]`, '--porcelain' ) );
		posts.push( pageId );
		await page.goto( `/?page_id=${ pageId }` );

		await page.evaluate( () => {
			( window as any ).openedLinks = [];
			document.addEventListener( 'dotnote:open', ( event ) => ( window as any ).openedLinks.push( ( event as CustomEvent ).detail.hotspot.link ) );
		} );
		const button = ( name: string ) => page.locator( '.dotnote' ).getByRole( 'button', { name, exact: true } );
		const link = page.locator( '.dotnote__popover:popover-open' ).getByRole( 'link' );

		await button( 'Rug' ).click();
		await expect( page.locator( '.dotnote__popover:popover-open' ) ).toHaveText( 'Rug' );
		await expect( link ).toHaveCount( 0 );
		await page.keyboard.press( 'Escape' );

		await button( 'Chair' ).click();
		await expect( link ).toHaveAccessibleName( 'Read more' );
		await expect( link ).toHaveAccessibleDescription( 'Chair' );
		await expect( link ).toHaveAttribute( 'href', 'https://example.org/?a=1&b=2' );
		await page.keyboard.press( 'Escape' );

		// With the keyboard: open the Popover, Tab to its link, follow it.
		await button( 'Lamp' ).press( 'Enter' );
		await expect( link ).toHaveAccessibleName( 'About the lamp' );
		expect( await page.evaluate( () => ( window as any ).openedLinks ) ).toEqual( [ links[ 2 ], links[ 1 ], links[ 0 ] ] );
		expect( savedLinks( postId ) ).toEqual( links );

		await page.keyboard.press( 'Tab' );
		await expect( link ).toBeFocused();
		await page.keyboard.press( 'Enter' );
		await expect( page ).toHaveTitle( new RegExp( `Link target e2e ${ suffix }` ) );
		expect( page.context().pages() ).toHaveLength( 1 );
	} );
} );
