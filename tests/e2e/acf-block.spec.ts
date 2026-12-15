import { type Locator, type Page } from '@playwright/test';
import {
	expect,
	test,
	blockEditForm,
	blockPreview,
	clickAt,
	closeExpandedEditor,
	createPostWithBlocks,
	editorCanvas,
	editorCanvasFrame,
	expectUniqueIds,
	isEditorIframed,
	loadedImage,
	META_BLOCK,
	openBlockEditor,
	openExpandedEditor,
	selectBlock,
	selectedBlockId,
	TEST_BLOCKS,
	wp,
	wpEval,
} from './helpers';

const suffix = Date.now();
const fieldGroupKey = `group_e2e_block_post_photo_${ suffix }`;

const images: Record< 'block' | 'other' | 'post', number > = { block: 0, other: 0, post: 0 };
const stems: Record< number, RegExp > = {};
const posts: number[] = [];

/**
 * Asserts that a Hotspot Field shows an attachment's image (in any size).
 *
 * @param field        The Hotspot Field.
 * @param attachmentId Attachment ID.
 */
async function expectImage( field: Locator, attachmentId: number ): Promise< Locator > {
	const image = await loadedImage( field );
	await expect( image ).toHaveAttribute( 'src', stems[ attachmentId ] );
	return image;
}

/**
 * The buttons of a rendered Hotspot Field: accessible name and position, in
 * percent, as its style places them.
 *
 * @param rendered Rendered Hotspot Field, or what contains it.
 */
function renderedHotspots( rendered: Locator ): Promise< Array< { name: string; left: number; top: number } > > {
	return rendered.locator( '.dotnote button' ).evaluateAll( ( buttons: HTMLElement[] ) =>
		buttons.map( ( button ) => ( {
			name: button.textContent?.trim() ?? '',
			left: parseFloat( button.style.left ),
			top: parseFloat( button.style.top ),
		} ) )
	);
}

/**
 * Asserts, until it holds, that a rendered Hotspot Field shows Hotspots with
 * these names, in order, near these positions.
 *
 * @param rendered Rendered Hotspot Field, or what contains it.
 * @param expected Names and positions, in percent.
 */
async function expectRendered( rendered: Locator, expected: Array< { name: string; left: number; top: number } > ): Promise< void > {
	let actual: Awaited< ReturnType< typeof renderedHotspots > > = [];
	const matches = async (): Promise< boolean > => {
		actual = await renderedHotspots( rendered );
		return (
			actual.length === expected.length &&
			actual.every( ( hotspot, index ) => hotspot.name === expected[ index ].name && Math.abs( hotspot.left - expected[ index ].left ) < 1 && Math.abs( hotspot.top - expected[ index ].top ) < 1 )
		);
	};

	await expect.poll( matches, { message: `rendered Hotspots match ${ JSON.stringify( expected ) }` } ).toBe( true ).catch( ( error: Error ) => {
		throw new Error( `${ error.message }\nLast seen: ${ JSON.stringify( actual ) }` );
	} );
}

/**
 * The position of a marker, in percent, from its style.
 *
 * @param marker Marker.
 */
function markerPosition( marker: Locator ): Promise< { left: number; top: number } > {
	return marker.evaluate( ( node: HTMLElement ) => ( { left: parseFloat( node.style.left ), top: parseFloat( node.style.top ) } ) );
}

/**
 * Saves the post in the block editor and waits until it is saved. The editor
 * may count the post as changed again by then: when the input the editor typed
 * in loses focus, ACF writes the same data to a version 2 block once more.
 *
 * @param page Playwright page.
 */
async function saveBlocks( page: Page ): Promise< void > {
	const saved = page.waitForResponse( ( response ) => response.request().method() === 'POST' && /\/wp\/v2\/posts\/\d+([?&]|$)/.test( decodeURIComponent( response.url() ) ) );
	await page.getByRole( 'region', { name: 'Editor top bar' } ).getByRole( 'button', { name: /^(Save|Update)$/ } ).click();
	expect( ( await saved ).ok(), 'the post is saved' ).toBe( true );
	await page.waitForFunction( () => {
		const { select } = ( window as any ).wp.data;
		return ! select( 'core/editor' ).isSavingPost() && ! select( 'core/edit-post' ).isSavingMetaBoxes();
	} );
}

test.describe( 'Hotspot Field in ACF blocks', () => {
	// Tall enough for the block settings sidebar to show the whole field.
	test.use( { viewport: { width: 1400, height: 1600 } } );

	test.beforeAll( () => {
		// A top-level image field named like the blocks' Linked Image Field,
		// with another image: the blocks must not use it.
		wpEval( `
			$result = acf_import_field_group( array(
				'key'      => '${ fieldGroupKey }',
				'title'    => 'Block e2e post photo ${ suffix }',
				'fields'   => array(
					array( 'key' => 'field_e2e_block_post_photo_${ suffix }', 'label' => 'Post photo', 'name' => 'photo', 'type' => 'image', 'return_format' => 'id' ),
				),
				'location' => array( array( array( 'param' => 'post_type', 'operator' => '==', 'value' => 'post' ) ) ),
			) )['ID'];
		` );

		for ( const name of Object.keys( images ) as Array< keyof typeof images > ) {
			images[ name ] = Number( wp( 'media', 'import', 'wp-content/plugins/dotnote-for-acf/tests/fixtures/hotspot-photo.jpg', `--title=${ name } ${ suffix }`, `--alt=${ name } image`, '--porcelain' ) );
			const url = wpEval< string >( `$result = wp_get_attachment_url( ${ images[ name ] } );` );
			const stem = url.replace( /\.jpe?g$/, '' ).replace( /[.*+?^${}()|[\]\\]/g, '\\$&' );
			stems[ images[ name ] ] = new RegExp( `^${ stem }(-\\d+x\\d+)?\\.jpe?g$` );
		}
	} );

	test.afterAll( () => {
		wpEval( `
			$group = acf_get_field_group( '${ fieldGroupKey }' );
			if ( $group ) { acf_delete_field_group( $group['ID'] ); }
			foreach ( array( ${ [ 0, ...posts ].join( ', ' ) } ) as $id ) { wp_delete_post( $id, true ); }
			foreach ( array( ${ Object.values( images ).join( ', ' ) } ) as $id ) { wp_delete_attachment( $id, true ); }
			$result = true;
		` );
	} );

	/**
	 * Creates a post holding blocks, with the post's own `photo` set to
	 * another image than the blocks'.
	 *
	 * @param blocks Blocks, as createPostWithBlocks() takes them.
	 */
	function createPost( blocks: Parameters< typeof createPostWithBlocks >[ 1 ] ): number {
		const postId = createPostWithBlocks( `Block e2e ${ suffix }`, blocks );
		posts.push( postId );
		wpEval( `$result = update_field( 'field_e2e_block_post_photo_${ suffix }', ${ images.post }, ${ postId } );` );
		return postId;
	}

	/**
	 * Gives a block's Hotspot a Link in the block settings sidebar, checks
	 * the preview, saves, and checks what visitors and the editor then see.
	 *
	 * @param page Playwright page.
	 * @param name Test block.
	 * @return Post ID.
	 */
	async function linkInBlock( page: Page, name: Parameters< typeof createPostWithBlocks >[ 1 ][ number ][ 'name' ] ): Promise< number > {
		// Loads the block editor twice, which takes long on ACF 6.6.
		test.slow();

		const postId = createPost( [ { name, image: images.block, hotspots: [ { x: 30, y: 40, label: 'Lamp' } ] } ] );
		const url = 'https://example.org/?a=1&b=2';
		const controls = async () => {
			const row = ( await selectBlock( page, 0 ) ).getByRole( 'listitem' );
			return { type: row.getByLabel( 'Link', { exact: true } ), address: row.getByLabel( 'Address' ), text: row.getByLabel( 'Link Text' ) };
		};
		const preview = () => blockPreview( page, 0 );

		await openBlockEditor( page, postId );
		const { type, address, text } = await controls();
		await expect( type ).toHaveValue( '' );

		// ACF refreshes the block while the Link is half-done: the inputs,
		// and what was typed in them, stay.
		const refreshed = page.waitForResponse( ( response ) => response.url().includes( 'admin-ajax.php' ) && ( response.request().postData() ?? '' ).includes( 'fetch-block' ) );
		await type.selectOption( 'URL' );
		await text.fill( 'See "it"' );
		await refreshed;
		await expect( preview().locator( '.dotnote' ) ).toHaveCount( 1 );
		await expect( text ).toHaveValue( 'See "it"' );
		await address.fill( url );
		await expect( preview().locator( '.dotnote__popover a' ) ).toHaveAttribute( 'href', url );
		await expect( preview().locator( '.dotnote__popover a' ) ).toHaveText( 'See "it"' );

		await saveBlocks( page );
		await page.goto( `/?p=${ postId }` );
		await page.locator( '.hotspot-test-block' ).getByRole( 'button', { name: 'Lamp' } ).click();
		await expect( page.getByRole( 'link', { name: 'See "it"' } ) ).toHaveAttribute( 'href', url );

		await openBlockEditor( page, postId );
		const reopened = await controls();
		await expect( reopened.type ).toHaveValue( 'url' );
		await expect( reopened.address ).toHaveValue( url );
		await expect( reopened.text ).toHaveValue( 'See "it"' );

		return postId;
	}

	/**
	 * Links a block's Hotspot to a post in the block settings sidebar, checks
	 * the preview, saves, and checks what visitors and the editor then see.
	 *
	 * @param page Playwright page.
	 * @param name Test block.
	 * @return IDs of the post holding the block and of the Linked Post.
	 */
	async function linkPostInBlock( page: Page, name: Parameters< typeof createPostWithBlocks >[ 1 ][ number ][ 'name' ] ): Promise< { postId: number; targetId: number } > {
		// Loads the block editor twice, which takes long on ACF 6.6.
		test.slow();

		const title = `Giraffe ${ suffix } ${ name.replace( /\W+/g, ' ' ) }`;
		const targetId = Number( wp( 'post', 'create', '--post_type=page', '--post_status=publish', `--post_title=${ title }`, '--porcelain' ) );
		posts.push( targetId );
		const url = wpEval< string >( `$result = get_permalink( ${ targetId } );` );
		const postId = createPost( [ { name, image: images.block, hotspots: [ { x: 30, y: 40, label: '' } ] } ] );
		const row = async () => ( await selectBlock( page, 0 ) ).getByRole( 'listitem' );

		await openBlockEditor( page, postId );
		const edited = await row();
		await edited.getByLabel( 'Link', { exact: true } ).selectOption( 'Post' );
		await edited.getByRole( 'combobox', { name: 'Search posts' } ).fill( title );
		await edited.locator( '[role="option"]' ).first().click();
		await expect( edited.getByRole( 'group', { name: 'Post' } ) ).toContainText( `${ title } Page` );
		await expect( edited.getByLabel( 'Label' ) ).toHaveValue( title );
		await expect( blockPreview( page, 0 ).locator( '.dotnote__popover a' ) ).toHaveAttribute( 'href', url );

		// The row still shows the post after the block was left and selected
		// again, when ACF may show its fields anew.
		await page.evaluate( () => ( window as any ).wp.data.dispatch( 'core/block-editor' ).clearSelectedBlock() );
		await expect( ( await row() ).getByRole( 'group', { name: 'Post' } ) ).toContainText( title );

		await saveBlocks( page );
		await page.goto( `/?p=${ postId }` );
		await page.locator( '.hotspot-test-block' ).getByRole( 'button', { name: title } ).click();
		await expect( page.getByRole( 'link', { name: 'Read more' } ) ).toHaveAttribute( 'href', url );

		await openBlockEditor( page, postId );
		await expect( ( await row() ).getByRole( 'group', { name: 'Post' } ) ).toContainText( `${ title } Page` );

		return { postId, targetId };
	}

	for ( const { version, name } of TEST_BLOCKS ) {
		test.describe( `ACF block version ${ version }`, () => {
			test( 'an editor links a Hotspot to a URL; the preview, the page and the reopened editor show it', async ( { page } ) => {
				await linkInBlock( page, name );
			} );

			test( 'an editor links a Hotspot to a post; the preview, the page and the reopened editor show it', async ( { page } ) => {
				await linkPostInBlock( page, name );
			} );

			test( 'with "Post types" chosen, the search finds only those, and a Link to another type shows no link', async ( { page } ) => {
				const title = `Okapi ${ suffix } v${ version }`;
				const create = ( type: string ) => Number( wp( 'post', 'create', `--post_type=${ type }`, '--post_status=publish', `--post_title=${ title }`, '--porcelain' ) );
				const targets = { page: create( 'page' ), post: create( 'post' ) };
				posts.push( targets.page, targets.post );
				const postId = createPost( [
					{ name, image: images.block, hotspots: [ { x: 30, y: 40, label: 'Lamp', link: { type: 'post', post_id: targets.post, text: '' } }, { x: 60, y: 60, label: 'Chair' } ] },
				] );
				const fieldKey = `field_${ name.replace( 'acf/', '' ).replace( /-/g, '_' ) }_hotspots`;

				wpEval( `$result = update_option( 'dotnote_tests_post_types', array( '${ fieldKey }' => array( 'page' ) ) );` );
				try {
					await openBlockEditor( page, postId );
					const rows = ( await selectBlock( page, 0 ) ).getByRole( 'listitem' );
					await expect( rows.nth( 0 ).getByRole( 'group', { name: 'Post' } ) ).toContainText( /does not allow links to this type of post/ );
					await expect( blockPreview( page, 0 ).locator( '.dotnote__popover' ) ).toHaveCount( 2 );
					await expect( blockPreview( page, 0 ).locator( '.dotnote__popover a' ) ).toHaveCount( 0 );

					await rows.nth( 1 ).getByLabel( 'Link', { exact: true } ).selectOption( 'Post' );
					await rows.nth( 1 ).getByRole( 'combobox', { name: 'Search posts' } ).fill( title );
					const results = rows.nth( 1 ).locator( '[role="option"]' );
					await expect( results ).toHaveText( [ `${ title } Page` ] );
					await results.click();
					const links = blockPreview( page, 0 ).locator( '.dotnote__popover a' );
					await expect( links ).toHaveCount( 1 );
					await expect( links ).toHaveAttribute( 'href', wpEval< string >( `$result = get_permalink( ${ targets.page } );` ) );

					// The block keeps the Link that is not allowed.
					await saveBlocks( page );
					expect( wpEval< string >( `$result = get_post( ${ postId } )->post_content;` ) ).toMatch( new RegExp( `post_id(\\\\|u0022|")+:${ targets.post }\\b` ) );
				} finally {
					wpEval( `$result = delete_option( 'dotnote_tests_post_types' );` );
				}
			} );

			test( 'the text an editor pastes or types last is in the preview and is saved', async ( { page } ) => {
				const postId = createPost( [ { name, image: images.block, hotspots: [ { x: 30, y: 40, label: 'Lamp' } ] } ] );
				const row = async () => ( await selectBlock( page, 0 ) ).getByRole( 'listitem' );
				const popover = ( rendered: Locator ) => rendered.locator( '.dotnote [popover]' );

				// fill() enters the whole text at once, like a paste: one
				// event, and nothing after it that could update the block.
				await openBlockEditor( page, postId );
				await ( await row() ).getByLabel( 'Label' ).fill( 'Brass lamp' );
				await expectRendered( blockPreview( page, 0 ), [ { name: 'Brass lamp', left: 30, top: 40 } ] );

				// Typed key by key, the last character counts too.
				await ( await row() ).getByLabel( 'Description' ).pressSequentially( 'Made in 1920', { delay: 50 } );
				await expect( popover( blockPreview( page, 0 ) ) ).toContainText( 'Made in 1920' );

				await saveBlocks( page );
				await page.goto( `/?p=${ postId }` );
				const rendered = page.locator( '.hotspot-test-block' );
				await expectRendered( rendered, [ { name: 'Brass lamp', left: 30, top: 40 } ] );
				await expect( popover( rendered ) ).toContainText( 'Made in 1920' );
			} );

			test( 'an editor places, moves, reorders and removes Hotspots on the block’s image; the preview follows and visitors see the result', async ( { page } ) => {
				const postId = createPost( [ { name, image: images.block, hotspots: [] } ] );
				await openBlockEditor( page, postId );
				const preview = blockPreview( page, 0 );

				// The block's own Linked Image Field, not the post's field of
				// the same name.
				const field = await selectBlock( page, 0 );
				const image = await expectImage( field, images.block );
				const rows = field.getByRole( 'listitem' );
				const marker = ( label: string ) => field.getByRole( 'button', { name: label, exact: true } );

				// Clicking the image adds Hotspots, which the preview shows.
				await clickAt( image, 0.25, 0.5 );
				await expect( rows ).toHaveCount( 1 );
				await expect( rows.nth( 0 ).getByLabel( 'Label' ) ).toBeFocused();
				await page.keyboard.type( 'Lamp' );
				await clickAt( image, 0.75, 0.2 );
				await expect( rows ).toHaveCount( 2 );
				await rows.nth( 1 ).getByLabel( 'Label' ).fill( 'Chair' );
				await expectRendered( preview, [
					{ name: 'Lamp', left: 25, top: 50 },
					{ name: 'Chair', left: 75, top: 20 },
				] );

				// Arrow keys move the selected marker; Shift moves it further.
				const lamp = await markerPosition( marker( 'Hotspot 1: Lamp' ) );
				await marker( 'Hotspot 1: Lamp' ).focus();
				await page.keyboard.press( 'ArrowRight' );
				await page.keyboard.press( 'Shift+ArrowDown' );
				await expect.poll( () => markerPosition( marker( 'Hotspot 1: Lamp' ) ) ).toEqual( { left: lamp.left + 0.5, top: lamp.top + 5 } );
				await expect( marker( 'Hotspot 1: Lamp' ) ).toBeFocused();

				// Dragging moves a marker.
				const chair = await markerPosition( marker( 'Hotspot 2: Chair' ) );
				const imageBox = ( await image.boundingBox() )!;
				const chairBox = ( await marker( 'Hotspot 2: Chair' ).boundingBox() )!;
				await page.mouse.move( chairBox.x + chairBox.width / 2, chairBox.y + chairBox.height / 2 );
				await page.mouse.down();
				await page.mouse.move( chairBox.x + chairBox.width / 2 - imageBox.width * 0.1, chairBox.y + chairBox.height / 2 + imageBox.height * 0.3, { steps: 5 } );
				await page.mouse.up();
				const dragged = await markerPosition( marker( 'Hotspot 2: Chair' ) );
				expect( dragged.left ).toBeCloseTo( chair.left - 10, 0 );
				expect( dragged.top ).toBeCloseTo( chair.top + 30, 0 );

				await expectRendered( preview, [
					{ name: 'Lamp', left: lamp.left + 0.5, top: lamp.top + 5 },
					{ name: 'Chair', left: dragged.left, top: dragged.top },
				] );

				// Up/Down reorder the Hotspots; Remove removes one.
				await rows.nth( 1 ).getByRole( 'button', { name: 'Move Hotspot 2: Chair up' } ).click();
				await expect( rows.nth( 0 ).getByLabel( 'Label' ) ).toHaveValue( 'Chair' );
				await expectRendered( preview, [
					{ name: 'Chair', left: dragged.left, top: dragged.top },
					{ name: 'Lamp', left: lamp.left + 0.5, top: lamp.top + 5 },
				] );
				await rows.nth( 1 ).getByRole( 'button', { name: 'Remove Hotspot 2: Lamp' } ).click();
				await expect( rows ).toHaveCount( 1 );
				await expectRendered( preview, [ { name: 'Chair', left: dragged.left, top: dragged.top } ] );

				// The preview shows the Hotspots on the block's image, with the
				// frontend's styles.
				const previewImage = preview.getByRole( 'img', { name: 'block image' } );
				await expect( previewImage ).toHaveAttribute( 'src', stems[ images.block ] );
				const previewBox = ( await previewImage.boundingBox() )!;
				const buttonBox = ( await preview.getByRole( 'button', { name: 'Chair' } ).boundingBox() )!;
				expect( ( ( buttonBox.x + buttonBox.width / 2 - previewBox.x ) / previewBox.width ) * 100 ).toBeCloseTo( dragged.left, 0 );
				expect( ( ( buttonBox.y + buttonBox.height / 2 - previewBox.y ) / previewBox.height ) * 100 ).toBeCloseTo( dragged.top, 0 );

				// Saved, visitors see the block's image with its Hotspot.
				await saveBlocks( page );
				await page.goto( `/?p=${ postId }` );
				const rendered = page.locator( '.hotspot-test-block' );
				await expect( rendered.getByRole( 'img', { name: 'block image' } ) ).toBeVisible();
				await expectRendered( rendered, [ { name: 'Chair', left: dragged.left, top: dragged.top } ] );
			} );

			test( 'two blocks on a page each use their own image, and their previews keep ids unique', async ( { page } ) => {
				const hotspots = [ { x: 30, y: 40, label: 'Lamp' } ];
				const postId = createPost( [
					{ name, image: images.block, hotspots },
					{ name, image: images.other, hotspots },
				] );
				await openBlockEditor( page, postId );

				await expectRendered( blockPreview( page, 0 ), [ { name: 'Lamp', left: 30, top: 40 } ] );
				await expectRendered( blockPreview( page, 1 ), [ { name: 'Lamp', left: 30, top: 40 } ] );
				await expectUniqueIds( editorCanvasFrame( page ), '.dotnote' );

				await expectImage( await selectBlock( page, 0 ), images.block );
				await expectImage( await selectBlock( page, 1 ), images.other );

				// A change in one block refreshes its preview, which keeps its
				// ids apart from the other block's.
				const field = await selectBlock( page, 1 );
				await clickAt( await loadedImage( field ), 0.6, 0.6 );
				await field.getByRole( 'listitem' ).nth( 1 ).getByLabel( 'Label' ).fill( 'Rug' );
				await expectRendered( blockPreview( page, 1 ), [
					{ name: 'Lamp', left: 30, top: 40 },
					{ name: 'Rug', left: 60, top: 60 },
				] );
				await expectRendered( blockPreview( page, 0 ), [ { name: 'Lamp', left: 30, top: 40 } ] );
				await expectUniqueIds( editorCanvasFrame( page ), '.dotnote' );

				// Each preview's buttons open their own block's Popovers.
				for ( const index of [ 0, 1 ] ) {
					const button = blockPreview( page, index ).getByRole( 'button', { name: 'Lamp' } );
					const target = await button.getAttribute( 'popovertarget' );
					await expect( blockPreview( page, index ).locator( `[id="${ target }"]` ) ).toHaveCount( 1 );
				}
			} );
		} );
	}

	test( 'a block saving to post meta: an editor links a Hotspot to a URL, stored on the post', async ( { page } ) => {
		const postId = await linkInBlock( page, META_BLOCK );

		expect( wpEval( `$result = array_column( (array) get_field( 'hotspots', ${ postId } ), 'link' );` ) ).toEqual( [ { type: 'url', url: 'https://example.org/?a=1&b=2', text: 'See "it"' } ] );
	} );

	test( 'a block saving to post meta: an editor links a Hotspot to a post, stored on the post', async ( { page } ) => {
		const { postId, targetId } = await linkPostInBlock( page, META_BLOCK );

		expect( wpEval( `$result = get_post_meta( ${ postId }, 'hotspots', true )[0]['link'];` ) ).toEqual( { type: 'post', post_id: targetId, text: '' } );
	} );

	test( 'ACF block version 2 in Edit mode: an editor places, moves, reorders and removes Hotspots inside the block, which keeps the selection and the focus', async ( { page } ) => {
		const postId = createPost( [ { name: 'acf/hotspot-test-v2', image: images.block, hotspots: [], mode: 'edit' } ] );
		await openBlockEditor( page, postId );
		// In an iframed editor ACF shows version 2 blocks in Preview mode
		// only, with their fields in the block settings sidebar. The editor
		// is not iframed on WordPress before 7.1 when a version 2 block is
		// registered: the CI job on the oldest supported WordPress runs this.
		test.skip( isEditorIframed( page ), 'ACF offers no Edit mode in an iframed editor.' );
		const block = blockPreview( page, 0 );
		const clientId = await block.getAttribute( 'data-block' );
		const blockCount = () => page.evaluate( () => ( window as any ).wp.data.select( 'core/block-editor' ).getBlockCount() );

		// Edit mode: the block's fields, with the block's own image, show
		// inside the block in the editor's content.
		const field = await blockEditForm( page, 0 );
		const image = await expectImage( field, images.block );
		const rows = field.getByRole( 'listitem' );
		const marker = ( label: string ) => field.getByRole( 'button', { name: label, exact: true } );
		// ACF copies the form into the block's data a moment after a change.
		const blockHotspots = () =>
			page.evaluate( ( id ) => ( window as any ).wp.data.select( 'core/block-editor' ).getBlockAttributes( id ).data.field_hotspot_test_v2_hotspots, clientId );
		const expectBlockKept = async (): Promise< void > => {
			await expect.poll( () => selectedBlockId( page ), 'the block stays selected' ).toBe( clientId );
			expect( await blockCount(), 'no block was added or removed' ).toBe( 1 );
			const value = await field.locator( 'input[type="hidden"]' ).inputValue();
			await expect.poll( blockHotspots, 'the block holds the field\'s Hotspots' ).toBe( value );
		};

		// Clicking the image adds Hotspots; typing goes to the new Label.
		await clickAt( image, 0.25, 0.5 );
		await expect( rows ).toHaveCount( 1 );
		await expect( rows.nth( 0 ).getByLabel( 'Label' ) ).toBeFocused();
		await page.keyboard.type( 'Lamp' );
		await expect( rows.nth( 0 ).getByLabel( 'Label' ) ).toHaveValue( 'Lamp' );
		await clickAt( image, 0.75, 0.2 );
		await expect( rows ).toHaveCount( 2 );
		await expect( rows.nth( 1 ).getByLabel( 'Label' ) ).toBeFocused();
		await page.keyboard.type( 'Chair' );
		await expect( rows.nth( 1 ).getByLabel( 'Label' ) ).toHaveValue( 'Chair' );
		await expectBlockKept();


		// Arrow keys move the focused marker, which keeps the focus, rather
		// than moving through the editor's content.
		const lamp = await markerPosition( marker( 'Hotspot 1: Lamp' ) );
		await marker( 'Hotspot 1: Lamp' ).focus();
		for ( const key of [ 'ArrowRight', 'Shift+ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight' ] ) {
			await page.keyboard.press( key );
			await expect( marker( 'Hotspot 1: Lamp' ), `focus after ${ key }` ).toBeFocused();
		}
		await expect.poll( () => markerPosition( marker( 'Hotspot 1: Lamp' ) ) ).toEqual( { left: lamp.left + 0.5, top: lamp.top + 4.5 } );
		await expectBlockKept();

		// Dragging moves a marker, without dragging the block.
		const chair = await markerPosition( marker( 'Hotspot 2: Chair' ) );
		const imageBox = ( await image.boundingBox() )!;
		const chairBox = ( await marker( 'Hotspot 2: Chair' ).boundingBox() )!;
		await page.mouse.move( chairBox.x + chairBox.width / 2, chairBox.y + chairBox.height / 2 );
		await page.mouse.down();
		await page.mouse.move( chairBox.x + chairBox.width / 2 - imageBox.width * 0.1, chairBox.y + chairBox.height / 2 + imageBox.height * 0.3, { steps: 5 } );
		await page.mouse.up();
		const dragged = await markerPosition( marker( 'Hotspot 2: Chair' ) );
		expect( dragged.left ).toBeCloseTo( chair.left - 10, 0 );
		expect( dragged.top ).toBeCloseTo( chair.top + 30, 0 );
		await expect( rows ).toHaveCount( 2 );
		await expectBlockKept();

		// Up/Down reorder the Hotspots, Remove removes one; the focus stays
		// in the field.
		const focusInField = () => field.evaluate( ( node ) => node.contains( node.ownerDocument.activeElement ) );
		await rows.nth( 1 ).getByRole( 'button', { name: 'Move Hotspot 2: Chair up' } ).click();
		await expect( rows.nth( 0 ).getByLabel( 'Label' ) ).toHaveValue( 'Chair' );
		expect( await focusInField(), 'focus after Up' ).toBe( true );
		await rows.nth( 0 ).getByRole( 'button', { name: 'Move Hotspot 1: Chair down' } ).click();
		await expect( rows.nth( 0 ).getByLabel( 'Label' ) ).toHaveValue( 'Lamp' );
		expect( await focusInField(), 'focus after Down' ).toBe( true );
		await rows.nth( 0 ).getByRole( 'button', { name: 'Remove Hotspot 1: Lamp' } ).click();
		await expect( rows ).toHaveCount( 1 );
		await expect( rows.nth( 0 ).getByLabel( 'Label' ) ).toHaveValue( 'Chair' );
		expect( await focusInField(), 'focus after Remove' ).toBe( true );
		await expectBlockKept();

		// Saved, visitors see the block's image with its Hotspot.
		await saveBlocks( page );
		await page.goto( `/?p=${ postId }` );
		const rendered = page.locator( '.hotspot-test-block' );
		await expect( rendered.getByRole( 'img', { name: 'block image' } ) ).toBeVisible();
		await expectRendered( rendered, [ { name: 'Chair', left: dragged.left, top: dragged.top } ] );
	} );

	test( 'ACF block version 3: the expanded editor places and moves Hotspots, and the preview follows', async ( { page } ) => {
		const postId = createPost( [ { name: 'acf/hotspot-test-v3', image: images.block, hotspots: [ { x: 20, y: 30, label: 'Lamp' } ] } ] );
		await openBlockEditor( page, postId );
		await selectBlock( page, 0 );

		const dialog = await openExpandedEditor( page );
		const field = dialog.locator( '.acf-field-dotnote-hotspot' );
		const image = await expectImage( field, images.block );
		// The dialog slides into place: click once the image stands still.
		await expect
			.poll( async () => {
				const before = await image.boundingBox();
				await page.waitForTimeout( 200 );
				return JSON.stringify( before ) === JSON.stringify( await image.boundingBox() );
			} )
			.toBe( true );

		await clickAt( image, 0.7, 0.6 );
		const rows = field.getByRole( 'listitem' );
		await expect( rows ).toHaveCount( 2 );
		await page.keyboard.type( 'Chair' );

		const lamp = field.getByRole( 'button', { name: 'Hotspot 1: Lamp', exact: true } );
		await lamp.focus();
		await page.keyboard.press( 'ArrowRight' );
		await expect.poll( () => markerPosition( lamp ) ).toEqual( { left: 20.5, top: 30 } );
		await expect( dialog ).toBeVisible();

		// The preview behind the dialog follows, and keeps what was done
		// once the dialog is closed.
		const expected = [
			{ name: 'Lamp', left: 20.5, top: 30 },
			{ name: 'Chair', left: 70, top: 60 },
		];
		await expectRendered( blockPreview( page, 0 ), expected );
		await closeExpandedEditor( dialog );
		await expectRendered( blockPreview( page, 0 ), expected );

		// The block settings sidebar shows the same Hotspots.
		const sidebarField = await selectBlock( page, 0 );
		await expect( sidebarField.getByRole( 'listitem' ) ).toHaveCount( 2 );
		await expect( sidebarField.getByRole( 'listitem' ).nth( 1 ).getByLabel( 'Label' ) ).toHaveValue( 'Chair' );
		expect( await editorCanvas( page ).locator( '.dotnote' ).count() ).toBe( 1 );
	} );
} );
