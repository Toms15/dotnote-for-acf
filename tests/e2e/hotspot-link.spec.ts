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
 * Posts to search for: a page with HTML in its title, a post, and a draft.
 */
const zebra = { page: 0, post: 0, draft: 0 };
const ZEBRA_PAGE_TITLE = `Zebra <em>chair</em> &amp; &lt;b&gt;lamp&lt;/b&gt;<img src="x" onerror="window.titleRan = 1"> ${ suffix }`;

/**
 * Whether a URL is the REST API's search, with or without pretty permalinks.
 *
 * @param url URL.
 */
function isPostSearch( url: string ): boolean {
	return decodeURIComponent( url ).includes( '/wp/v2/search' );
}

/**
 * The parameters of a search request.
 *
 * @param url URL.
 */
function searchParams( url: string ): URLSearchParams {
	// Without pretty permalinks the route is a parameter itself.
	return new URL( url ).searchParams;
}

/**
 * The Link get_field() gives for a Linked Post.
 *
 * @param id   Post ID.
 * @param text Link Text.
 */
function postLink( id: number, text = '' ): Hotspot[ 'link' ] {
	return { type: 'post', url: wpEval< string >( `$result = get_permalink( ${ id } );` ), text, post_id: id };
}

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
function linkControls( row: Locator ): Record< 'type' | 'address' | 'text' | 'search' | 'results' | 'chosen' | 'remove', Locator > {
	const chosen = row.getByRole( 'group', { name: 'Post', exact: true } );

	return {
		type: row.getByRole( 'combobox', { name: 'Link', exact: true } ),
		address: row.getByRole( 'textbox', { name: 'Address', exact: true } ),
		text: row.getByRole( 'textbox', { name: 'Link Text', exact: true } ),
		search: row.getByRole( 'combobox', { name: 'Search posts', exact: true } ),
		// Not the options of the Link's <select>.
		results: row.getByRole( 'option' ).and( row.locator( '[role="option"]' ) ),
		chosen,
		remove: chosen.getByRole( 'button' ),
	};
}

/**
 * Notes what a field's live region announces from now on.
 *
 * @param field Hotspot Field.
 * @return Gives the announcements so far.
 */
async function listen( field: Locator ): Promise< () => Promise< string[] > > {
	await field.locator( '[role="status"][aria-live]' ).evaluate( ( node ) => {
		const heard: string[] = ( ( window as any ).heard = [] );
		new MutationObserver( () => {
			// A screen reader hears only a text that changed.
			if ( heard.at( -1 ) !== node.textContent ) {
				heard.push( node.textContent ?? '' );
			}
		} ).observe( node, { childList: true, characterData: true, subtree: true } );
	} );
	return () => field.page().evaluate( () => ( window as any ).heard.filter( Boolean ) );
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
	// The attachment and the synced pattern must never be found.
	Object.assign( zebra, wpEval( `
		kses_remove_filters();
		$create = static fn ( $type, $status, $title ) => wp_insert_post( array( 'post_type' => $type, 'post_status' => $status, 'post_author' => 1, 'post_title' => $title ) );
		wp_update_post( array( 'ID' => ${ imageId }, 'post_title' => 'Zebra photo ${ suffix }' ) );
		$result = array(
			'page'    => $create( 'page', 'publish', '${ ZEBRA_PAGE_TITLE }' ),
			'post'    => $create( 'post', 'publish', 'Zebra chair ${ suffix }' ),
			'draft'   => $create( 'page', 'draft', 'Zebra draft ${ suffix }' ),
			'pattern' => $create( 'wp_block', 'publish', 'Zebra pattern ${ suffix }' ),
		);
	` ) );
} );

test.afterAll( () => {
	wpEval( `
		$group = acf_get_field_group( '${ fieldGroupKey }' );
		if ( $group ) { acf_delete_field_group( $group['ID'] ); }
		foreach ( array( ${ [ targetId || 0, ...Object.values( zebra ), ...posts ].join( ', ' ) } ) as $id ) { wp_delete_post( $id, true ); }
		wp_delete_attachment( ${ imageId || 0 }, true );
		$result = true;
	` );
} );

/**
 * Chooses the "Post types" of the top-level Hotspot Field.
 *
 * @param types Post types; none for every type.
 */
function setPostTypes( ...types: string[] ): void {
	wpEval( `$field = acf_get_field( '${ hotspotFieldKey }' ); $field['post_types'] = json_decode( '${ JSON.stringify( types ) }' ); acf_update_field( $field ); $result = true;` );
}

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
			await expect( type.locator( 'option' ) ).toHaveText( [ 'None', 'Post', 'URL' ] );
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

	test( 'an editor searches posts with the keyboard, picks one, removes it and picks another', async ( { page } ) => {
		const postId = createPost( [ { x: 20, y: 20, label: '' }, { x: 50, y: 50, label: 'My own words' } ] );
		let field = await openField( page, postId );
		const rows = () => field.getByRole( 'listitem' );
		const controls = linkControls( rows().nth( 0 ) );
		const label = rows().nth( 0 ).getByLabel( 'Label' );

		await label.focus();
		await page.keyboard.press( 'Tab' );
		await page.keyboard.press( 'Tab' );
		await expect( controls.type ).toBeFocused();
		await page.keyboard.type( 'P' );
		await expect( controls.type.locator( 'option:checked' ) ).toHaveText( 'Post' );
		await expect( controls.address ).toBeHidden();
		await page.keyboard.press( 'Tab' );
		await expect( controls.search ).toBeFocused();
		await expect( controls.search ).toHaveAccessibleDescription( /arrow keys/ );
		await expect( controls.search ).toHaveAttribute( 'aria-expanded', 'false' );

		// Posts by title, with their type; not the attachment, the pattern
		// (a type that is not public) or the draft.
		const requested = page.waitForRequest( ( request ) => isPostSearch( request.url() ) );
		await page.keyboard.type( 'Zebra' );
		const params = searchParams( ( await requested ).url() );
		// WordPress's script numbers the parameter's items: subtype[0], …
		expect( [ ...params ].filter( ( [ name ] ) => name.startsWith( 'subtype[' ) ).map( ( [ , value ] ) => value ).sort(), params.toString() ).toEqual( [ 'page', 'post' ] );
		await expect( controls.results ).toHaveCount( 2 );
		await expect( controls.search ).toHaveAttribute( 'aria-expanded', 'true' );
		await expect( rows().nth( 0 ).getByRole( 'option', { name: `Zebra chair & <b>lamp</b> ${ suffix } Page`, exact: true } ) ).toBeVisible();
		await expect( rows().nth( 0 ).getByRole( 'option', { name: `Zebra chair ${ suffix } Post`, exact: true } ) ).toBeVisible();
		await expect( field.getByRole( 'status' ).filter( { hasText: 'Posts found: 2.' } ) ).toHaveCount( 1 );
		expect( await page.evaluate( () => ( window as any ).titleRan ), 'a title is text, not HTML' ).toBeUndefined();

		// Enter picks nothing before an option is active, and Escape closes.
		await page.keyboard.press( 'Enter' );
		await expect( controls.results ).toHaveCount( 2 );
		await page.keyboard.press( 'Escape' );
		await expect( controls.results ).toHaveCount( 0 );
		await expect( controls.search ).toHaveAttribute( 'aria-expanded', 'false' );
		await page.keyboard.press( 'ArrowDown' );
		await expect( controls.results ).toHaveCount( 2 );

		// Up from the start goes to the last one; on from there, to the first.
		await page.keyboard.press( 'ArrowUp' );
		await expect( controls.results.nth( 1 ) ).toHaveAttribute( 'aria-selected', 'true' );
		await page.keyboard.press( 'ArrowDown' );
		const active = rows().nth( 0 ).locator( '[role="option"][aria-selected="true"]' );
		await expect( active ).toHaveCount( 1 );
		await expect( controls.search ).toHaveAttribute( 'aria-activedescendant', ( await controls.results.nth( 0 ).getAttribute( 'id' ) )! );
		if ( ! ( await active.textContent() )!.includes( 'lamp' ) ) {
			await page.keyboard.press( 'ArrowDown' );
		}
		await page.keyboard.press( 'Enter' );

		// The row shows the post, and its title fills the empty Label.
		const pageTitle = `Zebra chair & <b>lamp</b> ${ suffix }`;
		await expect( controls.chosen ).toContainText( `${ pageTitle } Page` );
		await expect( controls.search ).toHaveCount( 0 );
		// A Label holds no tags: it is filled as it will be saved.
		const filledLabel = `Zebra chair & lamp ${ suffix }`;
		await expect( label ).toHaveValue( filledLabel );
		await expect( field.getByRole( 'button', { name: `Hotspot 1: ${ filledLabel }`, exact: true } ) ).toBeVisible();

		// Removed and replaced from the keyboard; the Label stays.
		await expect( controls.remove ).toBeFocused();
		await expect( controls.remove ).toHaveAccessibleName( `Remove the Link to ${ pageTitle }` );
		await page.keyboard.press( 'Enter' );
		await expect( controls.search ).toBeFocused();
		await page.keyboard.type( `Zebra chair ${ suffix }` );
		await rows().nth( 0 ).getByRole( 'option', { name: / Post$/ } ).click();
		await expect( controls.chosen ).toContainText( `Zebra chair ${ suffix } Post` );
		await expect( label ).toHaveValue( filledLabel );
		await label.fill( 'Chair' );

		// A Label already written is not changed.
		const second = linkControls( rows().nth( 1 ) );
		await second.type.selectOption( 'Post' );
		await second.search.fill( 'Zebra' );
		await rows().nth( 1 ).getByRole( 'option', { name: / Page$/ } ).click();
		await expect( second.chosen ).toContainText( pageTitle );
		await expect( rows().nth( 1 ).getByLabel( 'Label' ) ).toHaveValue( 'My own words' );

		// The Link follows its Hotspot when the list is reordered.
		await field.getByRole( 'button', { name: 'Move Hotspot 2: My own words up', exact: true } ).click();
		await expect( linkControls( rows().nth( 0 ) ).chosen ).toContainText( pageTitle );

		await save( page );
		expect( savedLinks( postId ) ).toEqual( [ postLink( zebra.page ), postLink( zebra.post ) ] );

		// A new title shows in the row; the Labels are the editor's.
		wp( 'post', 'update', String( zebra.page ), `--post_title=Renamed zebra ${ suffix }` );
		try {
			field = await openField( page, postId );
			await expect( linkControls( rows().nth( 0 ) ).chosen ).toContainText( `Renamed zebra ${ suffix } Page` );
			await expect( rows().nth( 0 ).getByLabel( 'Label' ) ).toHaveValue( 'My own words' );
			await expect( rows().nth( 1 ).getByLabel( 'Label' ) ).toHaveValue( 'Chair' );
		} finally {
			wpEval( `$result = wp_update_post( array( 'ID' => ${ zebra.page }, 'post_title' => '${ ZEBRA_PAGE_TITLE }' ) );` );
		}
	} );

	test( 'only the answer to the latest search is listed, and a failed or empty search says so', async ( { page } ) => {
		const postId = createPost( [ { x: 20, y: 20, label: 'Lamp' } ] );
		const field = await openField( page, postId );
		const { type, search, results, chosen } = linkControls( field.getByRole( 'listitem' ).first() );
		await type.selectOption( 'Post' );

		// "slow" is answered after "fast".
		let answerSlow = (): void => {};
		const slowAnswered = new Promise< void >( ( resolve ) => ( answerSlow = resolve ) );
		await page.route( ( url ) => isPostSearch( url.href ), async ( route ) => {
			const text = searchParams( route.request().url() ).get( 'search' );
			if ( text === 'broken' ) {
				return route.fulfill( { status: 500, json: { code: 'broken', message: 'Broken' } } );
			}
			if ( text === 'slow' ) {
				await slowAnswered;
			}
			return route.fulfill( { json: text === 'nothing' ? [] : [ { id: text === 'slow' ? 1 : zebra.post, title: `Found for ${ text }`, subtype: 'post' } ] } );
		} );

		const slowRequest = page.waitForRequest( ( request ) => isPostSearch( request.url() ) );
		await search.fill( 'slow' );
		await slowRequest;
		await search.fill( 'fast' );
		await expect( results ).toHaveText( [ 'Found for fast Post' ] );
		const slowResponse = page.waitForResponse( ( response ) => searchParams( response.url() ).get( 'search' ) === 'slow' );
		answerSlow();
		await ( await slowResponse ).finished();
		await page.waitForTimeout( 200 );
		await expect( results ).toHaveText( [ 'Found for fast Post' ] );

		// Typing on drops the results of the text before.
		await search.fill( 'nothing' );
		await expect( results ).toHaveCount( 0 );
		await expect( field.getByText( 'No posts found.' ).first() ).toBeVisible();
		await expect( field.getByRole( 'status' ).filter( { hasText: 'No posts found.' } ) ).toHaveCount( 1 );
		await search.fill( 'broken' );
		await expect( field.getByText( 'The search failed. Please try again.' ).first() ).toBeVisible();

		await search.fill( 'fast' );
		await results.first().click();
		await expect( chosen ).toContainText( 'Found for fast Post' );
	} );

	test( 'a Label filled from a title is the one that is saved', async ( { page } ) => {
		// Titles as the REST API gives them, and the Label each one gives.
		const titles = [
			[ 'Using the &lt;br&gt; tag', 'Using the tag' ],
			[ 'Shown as &amp;quot; &amp; a &lt; b', 'Shown as &quot; & a < b' ],
			[ 'I &lt;3 lamps', 'I' ],
			[ '&lt;a title="x &gt; y"&gt;Links&lt;/a&gt; and &lt;style&gt;p {}&lt;/style&gt;styles', 'Links and styles' ],
			[ '&lt;br&gt;', '' ],
		];
		const postId = createPost( titles.map( ( title, index ) => ( { x: 10 + index * 15, y: 20 } ) ) );
		const field = await openField( page, postId );
		const rows = field.getByRole( 'listitem' );
		await page.route( ( url ) => isPostSearch( url.href ), ( route ) =>
			route.fulfill( { json: [ { id: zebra.post, title: titles[ Number( searchParams( route.request().url() ).get( 'search' ) ) ][ 0 ], subtype: 'post' } ] } )
		);

		for ( const [ index, [ , expected ] ] of titles.entries() ) {
			const { type, search, results, chosen } = linkControls( rows.nth( index ) );
			await type.selectOption( 'Post' );
			await search.fill( String( index ) );
			await results.first().click();
			await expect( chosen ).toBeVisible();
			await expect( rows.nth( index ).getByLabel( 'Label' ) ).toHaveValue( expected );
		}

		// A title of nothing but tags leaves the Label to the editor.
		await rows.last().getByLabel( 'Label' ).fill( 'Break' );
		await save( page );
		const labels = wpEval< Hotspot[] >( `$result = get_post_meta( ${ postId }, 'link_hotspots', true );` ).map( ( { label } ) => label );
		expect( labels ).toEqual( [ ...titles.slice( 0, -1 ).map( ( [ , expected ] ) => expected ), 'Break' ] );
	} );

	test( 'the same number of results twice in a row is announced twice', async ( { page } ) => {
		const postId = createPost( [ { x: 20, y: 20, label: 'Lamp' } ] );
		const field = await openField( page, postId );
		const { type, search, results } = linkControls( field.getByRole( 'listitem' ).first() );
		await type.selectOption( 'Post' );
		await page.route( ( url ) => isPostSearch( url.href ), ( route ) =>
			route.fulfill( { json: [ { id: zebra.post, title: `Found for ${ searchParams( route.request().url() ).get( 'search' ) }`, subtype: 'post' } ] } )
		);

		const announced = await listen( field );

		await search.fill( 'one' );
		await expect( results ).toHaveText( [ 'Found for one Post' ] );
		await expect.poll( announced ).toEqual( [ 'Posts found: 1.' ] );
		await search.fill( 'two' );
		await expect( results ).toHaveText( [ 'Found for two Post' ] );
		await expect.poll( announced ).toEqual( [ 'Posts found: 1.', 'Posts found: 1.' ] );
	} );

	test( 'no number of results is announced once the list is closed, or while a newer search is pending', async ( { page } ) => {
		const postId = createPost( [ { x: 20, y: 20, label: 'Lamp' } ] );
		const field = await openField( page, postId );
		const { type, search, results } = linkControls( field.getByRole( 'listitem' ).first() );
		await type.selectOption( 'Post' );

		// As many posts as the text has letters; "slow" waits.
		let answerSlow = (): void => {};
		const slowAnswered = new Promise< void >( ( resolve ) => ( answerSlow = resolve ) );
		await page.route( ( url ) => isPostSearch( url.href ), async ( route ) => {
			const text = searchParams( route.request().url() ).get( 'search' )!;
			if ( text === 'slow' ) {
				await slowAnswered;
			}
			return route.fulfill( { json: [ ...text ].map( ( letter ) => ( { id: zebra.post, title: letter, subtype: 'post' } ) ) } );
		} );
		const announced = await listen( field );

		// Does something as soon as the next results show, from within the
		// page: the announcement waits less than a round trip may take.
		const onResults = ( action: 'escape' | 'type' ) =>
			search.evaluate( ( node, what ) => {
				const input = node as HTMLInputElement;
				const observer = new MutationObserver( () => {
					if ( input.getAttribute( 'aria-expanded' ) !== 'true' ) {
						return;
					}
					observer.disconnect();
					if ( what === 'escape' ) {
						input.dispatchEvent( new KeyboardEvent( 'keydown', { key: 'Escape', bubbles: true, cancelable: true } ) );
					} else {
						input.value = 'slow';
						input.dispatchEvent( new InputEvent( 'input', { bubbles: true } ) );
					}
					input.dataset.acted = what;
				} );
				observer.observe( input, { attributes: true, attributeFilter: [ 'aria-expanded' ] } );
			}, action );

		await onResults( 'escape' );
		await search.fill( 'ab' );
		await expect( search ).toHaveAttribute( 'data-acted', 'escape' );
		await expect( results ).toHaveCount( 0 );
		// Longer than an announcement waits.
		await page.waitForTimeout( 800 );
		expect( await announced() ).toEqual( [] );

		const slowRequest = page.waitForRequest( ( request ) => isPostSearch( request.url() ) && searchParams( request.url() ).get( 'search' ) === 'slow' );
		await onResults( 'type' );
		await search.fill( 'abc' );
		await expect( search ).toHaveAttribute( 'data-acted', 'type' );
		await slowRequest;
		await page.waitForTimeout( 800 );
		expect( await announced() ).toEqual( [] );

		// The newer search is announced, and so is the same number again.
		answerSlow();
		await expect.poll( announced ).toEqual( [ 'Posts found: 4.' ] );
		await search.fill( 'desk' );
		await expect.poll( announced ).toEqual( [ 'Posts found: 4.', 'Posts found: 4.' ] );
	} );

	test( 'picking a post with Enter held down keeps it; Enter and Space, pressed once, remove it', async ( { page } ) => {
		const postId = createPost( [ { x: 20, y: 20, label: '' } ] );
		const field = await openField( page, postId );
		const { type, search, results, chosen, remove } = linkControls( field.getByRole( 'listitem' ).first() );
		await type.selectOption( 'Post' );

		for ( const key of [ 'Enter', 'Space' ] ) {
			await search.fill( `Zebra chair ${ suffix }` );
			await expect( results.first() ).toBeVisible();
			await page.keyboard.press( 'ArrowDown' );
			// Down again without going up is a repeated key down.
			await page.keyboard.down( 'Enter' );
			await expect( remove ).toBeFocused();
			await page.keyboard.down( 'Enter' );
			await page.keyboard.down( 'Enter' );
			await page.keyboard.up( 'Enter' );
			await expect( chosen ).toContainText( `Zebra chair ${ suffix } Post` );
			await expect( remove ).toBeFocused();

			await page.keyboard.press( key );
			await expect( chosen ).toHaveCount( 0 );
			await expect( search ).toBeFocused();
			await expect( search ).toHaveValue( '' );
		}

		await search.fill( `Zebra chair ${ suffix }` );
		await expect( results.first() ).toBeVisible();
		await page.keyboard.press( 'ArrowDown' );
		await page.keyboard.down( 'Enter' );
		await expect( remove ).toBeFocused();
		await page.keyboard.down( 'Enter' );
		await page.keyboard.up( 'Enter' );
		await save( page );
		expect( savedLinks( postId ) ).toEqual( [ postLink( zebra.post ) ] );
	} );

	test( 'a saved Link to a post that can no longer be linked says so, and is gone once saved', async ( { page } ) => {
		// An attachment stands for any post of a type that cannot be linked.
		const postId = createPost( [
			{ x: 20, y: 20, label: 'Photo', link: { type: 'post', post_id: imageId, text: '' } },
			{ x: 50, y: 50, label: 'Chair', link: { type: 'post', post_id: zebra.post, text: '' } },
		] );
		const field = await openField( page, postId );
		const row = ( index: number ) => linkControls( field.getByRole( 'listitem' ).nth( index ) );
		const notice = /can no longer be linked/;

		await expect( row( 0 ).chosen ).toContainText( `Zebra photo ${ suffix }` );
		await expect( row( 0 ).chosen ).toContainText( notice );
		await expect( row( 0 ).remove ).toHaveAccessibleDescription( notice );
		await expect( row( 1 ).chosen ).toContainText( `Zebra chair ${ suffix } Post` );
		await expect( row( 1 ).chosen ).not.toContainText( notice );

		await field.getByRole( 'listitem' ).nth( 1 ).getByLabel( 'Label' ).fill( 'Armchair' );
		await save( page );
		expect( savedLinks( postId ) ).toEqual( [ null, postLink( zebra.post ) ] );
	} );

	test( 'with "Post types" chosen, the search finds only those, and a saved Link to another type says so and survives saving', async ( { page } ) => {
		const postId = createPost( [
			{ x: 20, y: 20, label: 'Post', link: { type: 'post', post_id: zebra.post, text: '' } },
			{ x: 50, y: 50, label: 'Page' },
		] );
		// The same post in a field that allows every type.
		wpEval( `$result = update_field( '${ roomsFieldKey }', array( array( '${ roomsFieldKey }_hotspots' => array( array( 'x' => 10, 'y' => 10, 'label' => 'Bed', 'link' => array( 'type' => 'post', 'post_id' => ${ zebra.post } ) ) ) ) ), ${ postId } );` );
		const notice = /This field does not allow links to this type of post/;

		try {
			setPostTypes( 'page' );
			const field = await openField( page, postId );
			const row = ( index: number ) => linkControls( field.getByRole( 'listitem' ).nth( index ) );

			await expect( row( 0 ).chosen ).toContainText( `Zebra chair ${ suffix } Post` );
			await expect( row( 0 ).chosen ).toContainText( notice );
			await expect( row( 0 ).remove ).toHaveAccessibleDescription( notice );
			const room = page.locator( `.acf-row:not(.acf-clone) .acf-field[data-key="${ roomsFieldKey }_hotspots"]` ).getByRole( 'listitem' );
			await expect( linkControls( room ).chosen ).toContainText( `Zebra chair ${ suffix } Post` );
			await expect( linkControls( room ).chosen ).not.toContainText( notice );

			await row( 1 ).type.selectOption( 'Post' );
			const requested = page.waitForRequest( ( request ) => isPostSearch( request.url() ) );
			await row( 1 ).search.fill( 'Zebra' );
			const params = searchParams( ( await requested ).url() );
			expect( [ ...params ].filter( ( [ name ] ) => name.startsWith( 'subtype[' ) ).map( ( [ , value ] ) => value ) ).toEqual( [ 'page' ] );
			await expect( row( 1 ).results ).toHaveText( [ `Zebra chair & <b>lamp</b> ${ suffix } Page` ] );
			await row( 1 ).results.click();
			await expect( row( 1 ).chosen ).not.toContainText( notice );
			await save( page );
			expect( savedLinks( postId ) ).toEqual( [ null, postLink( zebra.page ) ] );

			// Allowed again, the Link is back without saving the post.
			setPostTypes( 'page', 'post' );
			expect( savedLinks( postId ) ).toEqual( [ postLink( zebra.post ), postLink( zebra.page ) ] );
		} finally {
			setPostTypes();
		}
	} );

	test( 'when no type in "Post types" is available, the search says so instead of looking for posts', async ( { page } ) => {
		const postId = createPost( [ { x: 20, y: 20, label: 'Lamp' } ] );

		try {
			setPostTypes( 'gone_type' );
			const field = await openField( page, postId );
			const row = field.getByRole( 'listitem' ).first();
			const { type, search, results } = linkControls( row );
			await type.selectOption( 'Post' );
			const searches: string[] = [];
			page.on( 'request', ( request ) => {
				if ( isPostSearch( request.url() ) ) {
					searches.push( request.url() );
				}
			} );
			// On screen and to screen readers: other words won't help.
			const noTypes = 'This field allows no post type that is available. Ask the site builder to check its “Post types” setting.';
			const announced = await listen( field );
			await search.fill( 'Zebra' );
			await expect( row.getByText( noTypes ) ).toBeVisible();
			await expect.poll( announced ).toEqual( [ noTypes ] );
			await expect( field.getByText( 'No posts found.' ) ).toHaveCount( 0 );
			await expect( results ).toHaveCount( 0 );
			expect( searches ).toEqual( [] );
		} finally {
			setPostTypes();
		}
	} );

	for ( const [ setting, types ] of [ [ 'empty', [] ], [ 'naming it', [ '2024' ] ] ] as const ) {
		test( `posts of a type with an all-digit name are found and linked, with "Post types" ${ setting }`, async ( { page } ) => {
			const title = `Quagga ${ suffix } ${ setting }`;

			try {
				wpEval( `$result = update_option( 'dotnote_tests_numeric_type', 1 );` );
				setPostTypes( ...types );
				const edition = Number( wp( 'post', 'create', '--post_type=2024', '--post_status=publish', `--post_title=${ title }`, '--porcelain' ) );
				posts.push( edition );
				const postId = createPost( [
					{ x: 20, y: 20, label: 'Saved', link: { type: 'post', post_id: edition, text: '' } },
					{ x: 50, y: 50, label: 'New' },
				] );
				const field = await openField( page, postId );
				const row = ( index: number ) => linkControls( field.getByRole( 'listitem' ).nth( index ) );

				await expect( row( 0 ).chosen ).toContainText( `${ title } Edition` );
				await expect( row( 0 ).chosen ).not.toContainText( /does not allow/ );

				await row( 1 ).type.selectOption( 'Post' );
				await row( 1 ).search.fill( title );
				await expect( row( 1 ).results ).toHaveText( [ `${ title } Edition` ] );
				await row( 1 ).results.click();
				await expect( row( 1 ).chosen ).toContainText( `${ title } Edition` );
				await expect( row( 1 ).chosen ).not.toContainText( /does not allow/ );
				await save( page );
				expect( savedLinks( postId ).map( ( link ) => link?.post_id ) ).toEqual( [ edition, edition ] );
			} finally {
				setPostTypes();
				wpEval( `$result = delete_option( 'dotnote_tests_numeric_type' );` );
			}
		} );
	}

	test( 'a saved Link to a post visitors cannot see shows the post to an editor who can, and survives saving', async ( { page } ) => {
		const deletedId = Number( wp( 'post', 'create', '--post_type=page', '--post_status=publish', `--post_title=Deleted e2e ${ suffix }`, '--porcelain' ) );
		const postId = createPost( [
			{ x: 20, y: 20, label: 'Draft', link: { type: 'post', post_id: zebra.draft, text: '' } },
			{ x: 50, y: 50, label: 'Deleted', link: { type: 'post', post_id: deletedId, text: '' } },
		] );
		wp( 'post', 'delete', String( deletedId ), '--force' );

		const field = await openField( page, postId );
		const rows = field.getByRole( 'listitem' );
		await expect( linkControls( rows.nth( 0 ) ).type ).toHaveValue( 'post' );
		await expect( linkControls( rows.nth( 0 ) ).chosen ).toContainText( `Zebra draft ${ suffix } Page` );
		await expect( linkControls( rows.nth( 1 ) ).chosen ).toContainText( 'This post was deleted, or you are not allowed to see it.' );
		await expect( linkControls( rows.nth( 1 ) ).remove ).toHaveAccessibleName( 'Remove the Link to this post' );

		await rows.nth( 0 ).getByLabel( 'Label' ).fill( 'Still a draft' );
		await save( page );
		expect( savedLinks( postId ) ).toEqual( [ null, null ] );
		wp( 'post', 'update', String( zebra.draft ), '--post_status=publish' );
		try {
			expect( savedLinks( postId ) ).toEqual( [ postLink( zebra.draft ), null ] );
		} finally {
			wp( 'post', 'update', String( zebra.draft ), '--post_status=draft' );
		}
	} );

	test( 'switching between Post and URL keeps the Link Text and saves only the chosen destination; no post saves as no Link', async ( { page } ) => {
		const postId = createPost( [
			{ x: 20, y: 20, label: 'To URL', link: { type: 'post', post_id: zebra.post, text: 'Words' } },
			{ x: 50, y: 50, label: 'To post', link: { type: 'url', url: '/old', text: 'More words' } },
			{ x: 80, y: 80, label: 'Half-done' },
		] );
		let field = await openField( page, postId );
		const row = ( index: number ) => linkControls( field.getByRole( 'listitem' ).nth( index ) );

		await row( 0 ).type.selectOption( 'URL' );
		await expect( row( 0 ).chosen ).toBeHidden();
		await expect( row( 0 ).text ).toHaveValue( 'Words' );
		await row( 0 ).address.fill( '/new' );

		await row( 1 ).type.selectOption( 'Post' );
		await expect( row( 1 ).address ).toBeHidden();
		await expect( row( 1 ).text ).toHaveValue( 'More words' );
		await row( 1 ).search.fill( 'Zebra' );
		await row( 1 ).results.filter( { hasText: / Post$/ } ).click();

		await row( 2 ).type.selectOption( 'Post' );
		await row( 2 ).text.fill( 'Nowhere' );

		await save( page );
		await expect( page.getByText( /Validation failed/ ) ).toHaveCount( 0 );
		expect( savedLinks( postId ) ).toEqual( [ { type: 'url', url: '/new', text: 'Words' }, postLink( zebra.post, 'More words' ), null ] );

		// The other destinations are gone.
		field = await openField( page, postId );
		await row( 0 ).type.selectOption( 'Post' );
		await expect( row( 0 ).search ).toHaveValue( '' );
		await row( 1 ).type.selectOption( 'URL' );
		await expect( row( 1 ).address ).toHaveValue( '' );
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

		await linkControls( row ).type.selectOption( 'Post' );
		await linkControls( row ).search.fill( 'Zebra' );
		await linkControls( row ).results.filter( { hasText: / Post$/ } ).click();
		await save( page );
		expect( wpEval( `$result = get_field( 'link_rooms', ${ postId } )[0]['room_hotspots'][0]['link'];` ) ).toEqual( postLink( zebra.post, 'Beds' ) );
		await openEditor( page, postId );
		await expect( linkControls( row ).chosen ).toContainText( `Zebra chair ${ suffix } Post` );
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

	test( 'visitors follow the link to a Linked Post, and get none to one they cannot see', async ( { page } ) => {
		const postId = createPost( [
			{ x: 30, y: 30, label: 'Lamp', link: { type: 'post', post_id: targetId, text: '' } },
			{ x: 70, y: 70, label: 'Rug', link: { type: 'post', post_id: zebra.draft, text: 'Hidden' } },
		] );
		const pageId = Number( wp( 'post', 'create', '--post_type=page', '--post_status=publish', `--post_title=Link e2e ${ suffix }`, `--post_content=[dotnote name="link_hotspots" post_id="${ postId }"]`, '--porcelain' ) );
		posts.push( pageId );
		await page.goto( `/?page_id=${ pageId }` );
		await page.evaluate( () => {
			( window as any ).openedLinks = [];
			document.addEventListener( 'dotnote:open', ( event ) => ( window as any ).openedLinks.push( ( event as CustomEvent ).detail.hotspot.link ) );
		} );
		const popover = page.locator( '.dotnote__popover:popover-open' );

		await page.locator( '.dotnote' ).getByRole( 'button', { name: 'Rug', exact: true } ).click();
		await expect( popover ).toHaveText( 'Rug' );
		await expect( popover.getByRole( 'link' ) ).toHaveCount( 0 );
		await page.keyboard.press( 'Escape' );

		await page.locator( '.dotnote' ).getByRole( 'button', { name: 'Lamp', exact: true } ).click();
		await expect( popover.getByRole( 'link' ) ).toHaveAccessibleName( 'Read more' );
		const links = savedLinks( postId );
		expect( links ).toEqual( [ postLink( targetId ), null ] );
		expect( await page.evaluate( () => ( window as any ).openedLinks ) ).toEqual( [ links[ 1 ], links[ 0 ] ] );
		await popover.getByRole( 'link' ).click();
		await expect( page ).toHaveTitle( new RegExp( `Link target e2e ${ suffix }` ) );
	} );
} );
