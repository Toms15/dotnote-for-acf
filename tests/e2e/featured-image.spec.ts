import { type Locator, type Page } from '@playwright/test';
import { expect, test, wp, wpEval, type Hotspot } from './helpers';

const suffix = Date.now();
const fieldGroupKey = `group_e2e_image_${ suffix }`;
const imageFieldKey = `field_e2e_image_photo_${ suffix }`;
const onFieldKey = `field_e2e_image_on_${ suffix }`;
const offFieldKey = `field_e2e_image_off_${ suffix }`;

/** Attachments: the image the Hotspots are on, and two featured images. */
const images = { photo: 0, lamp: 0, rug: 0 };

/** Linked Posts: with a featured image, with one without alternative text, and without one. */
const targets = { lamp: 0, rug: 0, chair: 0 };

const pages: number[] = [];
let postId: number;

/**
 * The Hotspots of both fields: Window and Rug sit at the image edges.
 */
function hotspots(): Array< Partial< Hotspot > > {
	const link = ( postIdToLink: number ) => ( { type: 'post', post_id: postIdToLink, text: '' } ) as const;

	return [
		{ x: 50, y: 50, label: 'Lamp', description: 'A brass lamp.', link: link( targets.lamp ) },
		{ x: 98, y: 4, label: 'Window', description: 'A tall window facing the garden, with linen curtains that let the morning light in.', link: link( targets.lamp ) },
		{ x: 2, y: 97, label: 'Rug', description: 'A wool rug.', link: link( targets.rug ) },
		{ x: 30, y: 60, label: 'Chair', description: 'An oak chair.', link: link( targets.chair ) },
		{ x: 70, y: 60, label: 'Shop', description: 'Where to buy it.', link: { type: 'url', url: 'https://example.org/shop', text: 'Shop' } },
	];
}

test.beforeAll( () => {
	wpEval( `
		$result = acf_import_field_group( array(
			'key'      => '${ fieldGroupKey }',
			'title'    => 'Featured image e2e ${ suffix }',
			'fields'   => array(
				array( 'key' => '${ imageFieldKey }', 'label' => 'Photo', 'name' => 'image_photo', 'type' => 'image', 'return_format' => 'id' ),
				array( 'key' => '${ onFieldKey }', 'label' => 'Hotspots', 'name' => 'image_on', 'type' => 'dotnote_hotspot', 'linked_image_field' => 'image_photo', 'show_featured_image' => 1 ),
				array( 'key' => '${ offFieldKey }', 'label' => 'Hotspots without images', 'name' => 'image_off', 'type' => 'dotnote_hotspot', 'linked_image_field' => 'image_photo' ),
			),
			'location' => array( array( array( 'param' => 'post_type', 'operator' => '==', 'value' => 'post' ) ) ),
		) )['ID'];
	` );

	const file = 'wp-content/plugins/dotnote-for-acf/tests/fixtures/hotspot-photo.jpg';
	images.photo = Number( wp( 'media', 'import', file, '--alt=A living room', '--porcelain' ) );
	images.lamp = Number( wp( 'media', 'import', file, '--alt=A brass lamp on a desk', '--porcelain' ) );
	images.rug = Number( wp( 'media', 'import', file, '--porcelain' ) );

	Object.assign( targets, wpEval( `
		$create = static function ( $title, $image ) {
			$id = wp_insert_post( array( 'post_type' => 'post', 'post_status' => 'publish', 'post_author' => 1, 'post_title' => $title ) );
			if ( $image ) { set_post_thumbnail( $id, $image ); }
			return $id;
		};
		$result = array(
			'lamp'  => $create( 'Lamp e2e ${ suffix }', ${ images.lamp } ),
			'rug'   => $create( 'Rug e2e ${ suffix }', ${ images.rug } ),
			'chair' => $create( 'Chair e2e ${ suffix }', 0 ),
		);
	` ) );

	const payload = Buffer.from( JSON.stringify( hotspots() ) ).toString( 'base64' );
	postId = wpEval< number >( `
		$post_id  = wp_insert_post( array( 'post_type' => 'post', 'post_status' => 'publish', 'post_author' => 1, 'post_title' => 'Featured image e2e ${ suffix }' ) );
		$hotspots = json_decode( base64_decode( '${ payload }' ), true );
		update_field( '${ imageFieldKey }', ${ images.photo }, $post_id );
		update_field( '${ onFieldKey }', $hotspots, $post_id );
		update_field( '${ offFieldKey }', $hotspots, $post_id );
		$result = $post_id;
	` );
} );

test.afterAll( () => {
	wpEval( `
		$group = acf_get_field_group( '${ fieldGroupKey }' );
		if ( $group ) { acf_delete_field_group( $group['ID'] ); }
		foreach ( array( ${ [ postId || 0, ...Object.values( targets ), ...pages ].join( ', ' ) } ) as $id ) { wp_delete_post( $id, true ); }
		foreach ( array( ${ Object.values( images ).join( ', ' ) } ) as $id ) { wp_delete_attachment( $id, true ); }
		$result = true;
	` );
} );

/**
 * Opens a page rendering one of the post's Hotspot Fields with the
 * shortcode, once the image the Hotspots are on has loaded.
 *
 * @param page Playwright page.
 * @param name Field name.
 */
async function openPage( page: Page, name: 'image_on' | 'image_off' ): Promise< void > {
	const pageId = Number( wp( 'post', 'create', '--post_type=page', '--post_status=publish', `--post_title=Featured image e2e ${ suffix }`, `--post_content=[dotnote name="${ name }" post_id="${ postId }"]`, '--porcelain' ) );
	pages.push( pageId );
	await page.goto( `/?page_id=${ pageId }` );
	const image = page.locator( '.dotnote > img' );
	await expect.poll( () => image.evaluate( ( img: HTMLImageElement ) => img.complete && img.naturalWidth > 0 ) ).toBe( true );
}

/**
 * One Hotspot's button and the Popover it controls.
 *
 * @param page  Playwright page.
 * @param label Label of the Hotspot.
 */
function hotspot( page: Page, label: string ): { button: Locator; popover: Locator } {
	const button = page.locator( '.dotnote' ).getByRole( 'button', { name: label, exact: true } );

	return { button, popover: button.locator( 'xpath=following-sibling::*[1][@popover]' ) };
}

/**
 * Whether a URL is for any size of an attachment's file.
 *
 * @param attachmentId Attachment ID.
 */
function fileOf( attachmentId: number ): RegExp {
	const stem = wpEval< string >( `$result = preg_replace( '/\\.jpe?g$/', '', basename( get_attached_file( ${ attachmentId } ) ) );` );

	return new RegExp( `/${ stem.replace( /[.*+?^${}()|[\]\\]/g, '\\$&' ) }(-\\d+x\\d+)?\\.jpe?g` );
}

/**
 * The size and place of an element, rounded to tenths of a pixel.
 *
 * @param locator Element.
 */
async function box( locator: Locator ): Promise< { x: number; y: number; width: number; height: number } > {
	const { x, y, width, height } = ( await locator.boundingBox() )!;
	const round = ( value: number ) => Math.round( value * 10 ) / 10;

	return { x: round( x ), y: round( y ), width: round( width ), height: round( height ) };
}

/**
 * The tint behind an element: whether its background colour is dark or
 * light, and whether it is faint (at most 20% opaque).
 *
 * @param locator Element.
 * @return Null for no background.
 */
async function tint( locator: Locator ): Promise< { shade: 'dark' | 'light'; faint: boolean } | null > {
	return locator.evaluate( ( element ) => {
		const canvas = document.createElement( 'canvas' ).getContext( '2d', { willReadFrequently: true } )!;
		canvas.fillStyle = getComputedStyle( element ).backgroundColor;
		canvas.fillRect( 0, 0, 1, 1 );
		const [ red, green, blue, alpha ] = canvas.getImageData( 0, 0, 1, 1 ).data;

		return 0 === alpha ? null : { shade: red + green + blue < 3 * 128 ? 'dark' : 'light', faint: alpha <= 51 };
	} );
}

test.describe( 'The Linked Post’s featured image in the Popover', () => {
	test( 'opens above the Label, Description and link, loads only once the Popover opens, and moves nothing as it loads', async ( { page } ) => {
		const lampFile = fileOf( images.lamp );
		const requested: string[] = [];
		page.on( 'request', ( request ) => {
			if ( lampFile.test( request.url() ) ) {
				requested.push( request.url() );
			}
		} );
		let release = () => {};
		const held = new Promise< void >( ( resolve ) => ( release = resolve ) );
		await page.route( lampFile, async ( route ) => {
			await held;
			await route.continue();
		} );

		await openPage( page, 'image_on' );
		await page.evaluate( () => {
			( window as any ).openedLinks = [];
			document.addEventListener( 'dotnote:open', ( event ) => ( window as any ).openedLinks.push( ( event as CustomEvent ).detail.hotspot.link ) );
		} );
		expect( requested, 'not loaded before the Popover opens' ).toEqual( [] );

		const { button, popover } = hotspot( page, 'Lamp' );
		await button.click();
		await expect( popover ).toBeVisible();
		const image = popover.getByRole( 'img', { name: 'A brass lamp on a desk', exact: true } );
		await expect( image ).toBeVisible();
		await expect.poll( () => requested.length ).toBeGreaterThan( 0 );
		expect( await image.evaluate( ( img: HTMLImageElement ) => img.complete ), 'still loading' ).toBe( false );

		// Its room is kept while it loads, tinted with the text colour, in a
		// light Popover and a dark one: nothing moves once it is there, and
		// the tint goes.
		const before = { popover: await box( popover ), image: await box( image ) };
		expect( before.image.height ).toBeGreaterThan( 50 );
		expect( await tint( image ), 'light Popover' ).toEqual( { shade: 'dark', faint: true } );
		await popover.evaluate( ( element ) => element.style.setProperty( '--dotnote-popover-color', '#fff' ) );
		expect( await tint( image ), 'dark Popover' ).toEqual( { shade: 'light', faint: true } );
		await popover.evaluate( ( element ) => element.style.removeProperty( '--dotnote-popover-color' ) );
		release();
		await expect.poll( () => image.evaluate( ( img: HTMLImageElement ) => img.complete && img.naturalWidth > 0 ) ).toBe( true );
		await page.evaluate( () => new Promise( ( resolve ) => requestAnimationFrame( () => requestAnimationFrame( resolve ) ) ) );
		expect( { popover: await box( popover ), image: await box( image ) } ).toEqual( before );
		expect( await tint( image ), 'loaded' ).toBeNull();

		// Featured image, Label, Description, link.
		expect( await popover.evaluate( ( element ) => Array.from( element.children, ( child ) => child.tagName ) ) ).toEqual( [ 'IMG', 'P', 'P', 'A' ] );
		await expect( popover.locator( ':scope > p' ) ).toHaveText( [ 'Lamp', 'A brass lamp.' ] );
		await expect( popover.getByRole( 'link' ) ).toHaveAccessibleName( 'Read more' );

		const link = wpEval< Hotspot[] >( `$result = get_field( 'image_on', ${ postId } );` )[ 0 ].link;
		expect( link ).toMatchObject( { type: 'post', post_id: targets.lamp, featured_image: images.lamp } );
		expect( await page.evaluate( () => ( window as any ).openedLinks ) ).toEqual( [ link ] );
	} );

	test( 'an image that is already there, after a reload or on coming back to the page, shows no tint', async ( { page } ) => {
		await openPage( page, 'image_on' );
		const { button, popover } = hotspot( page, 'Lamp' );
		const image = popover.locator( 'img' );
		const openLoaded = async ( when: string ) => {
			await button.click();
			await expect( popover ).toBeVisible();
			await expect.poll( () => image.evaluate( ( img: HTMLImageElement ) => img.complete && img.naturalWidth > 0 ), when ).toBe( true );
			await page.evaluate( () => new Promise( ( resolve ) => requestAnimationFrame( () => requestAnimationFrame( resolve ) ) ) );
			expect( await tint( image ), when ).toBeNull();
		};

		await openLoaded( 'first visit' );
		const url = page.url();

		await page.reload();
		await openLoaded( 'reload' );

		await popover.getByRole( 'link' ).click();
		await expect( page ).not.toHaveURL( url );
		await page.goBack();
		await expect( page ).toHaveURL( url );
		await openLoaded( 'back to the page' );
	} );

	test( 'without JavaScript the Popover’s image shows no tint', async ( { browser } ) => {
		const context = await browser.newContext( { javaScriptEnabled: false } );
		const page = await context.newPage();
		try {
			await openPage( page, 'image_on' );
			const { button, popover } = hotspot( page, 'Lamp' );
			await button.click();
			await expect( popover ).toBeVisible();
			const image = popover.locator( 'img' );
			await expect.poll( () => image.evaluate( ( img: HTMLImageElement ) => img.complete && img.naturalWidth > 0 ) ).toBe( true );
			expect( await tint( image ) ).toBeNull();
		} finally {
			await context.close();
		}
	} );

	test( 'an image that fails to load loses its tint', async ( { page } ) => {
		const rugFile = fileOf( images.rug );
		let release = () => {};
		const held = new Promise< void >( ( resolve ) => ( release = resolve ) );
		await page.route( rugFile, async ( route ) => {
			await held;
			await route.abort();
		} );

		await openPage( page, 'image_on' );
		const { button, popover } = hotspot( page, 'Rug' );
		const image = popover.locator( 'img' );

		// Closed before it has loaded: the tint is still there when it opens
		// again, and goes when the image fails.
		await button.click();
		await expect( popover ).toBeVisible();
		expect( await tint( image ), 'loading' ).not.toBeNull();
		await page.keyboard.press( 'Escape' );
		await expect( popover ).toBeHidden();
		await button.click();
		await expect( popover ).toBeVisible();
		expect( await tint( image ), 'opened again, still loading' ).not.toBeNull();

		release();
		await expect.poll( () => image.evaluate( ( img: HTMLImageElement ) => img.complete ) ).toBe( true );
		await expect.poll( () => tint( image ), 'failed' ).toBeNull();
	} );

	test( 'an image without alternative text is left to the Label that follows it', async ( { page } ) => {
		await openPage( page, 'image_on' );
		const { button, popover } = hotspot( page, 'Rug' );

		await button.click();
		await expect( popover.locator( 'img' ) ).toBeVisible();
		await expect( popover.locator( 'img' ) ).toHaveAttribute( 'alt', '' );
		await expect( popover.getByRole( 'img' ) ).toHaveCount( 0 );
		await expect( popover.getByRole( 'link' ) ).toHaveAccessibleDescription( 'Rug' );
	} );

	test( 'no image and no placeholder for a post without one, a URL Link, or with the setting off', async ( { page } ) => {
		await openPage( page, 'image_on' );
		for ( const label of [ 'Chair', 'Shop' ] ) {
			const { button, popover } = hotspot( page, label );
			await button.click();
			await expect( popover ).toBeVisible();
			expect( await popover.evaluate( ( element ) => Array.from( element.children, ( child ) => child.tagName ) ), label ).toEqual( [ 'P', 'P', 'A' ] );
			await page.keyboard.press( 'Escape' );
		}

		await openPage( page, 'image_off' );
		await expect( page.locator( '.dotnote__popover img' ) ).toHaveCount( 0 );
		const { button, popover } = hotspot( page, 'Lamp' );
		await button.click();
		await expect( popover ).toHaveText( 'LampA brass lamp.Read more' );
	} );

	for ( const viewport of [ { width: 320, height: 568 }, { width: 568, height: 320 } ] ) {
		test( `on a ${ viewport.width }×${ viewport.height } screen the Popover and its image stay inside the viewport`, async ( { page } ) => {
			await page.setViewportSize( viewport );
			await openPage( page, 'image_on' );

			for ( const label of [ 'Lamp', 'Window', 'Rug' ] ) {
				const { button, popover } = hotspot( page, label );
				await button.scrollIntoViewIfNeeded();
				await button.click();
				const image = popover.locator( 'img' );
				await expect.poll( () => image.evaluate( ( img: HTMLImageElement ) => img.complete && img.naturalWidth > 0 ) ).toBe( true );

				await expect( async () => {
					const outer = await box( popover );
					const inner = await box( image );
					expect( outer.x, label ).toBeGreaterThanOrEqual( 0 );
					expect( outer.y, label ).toBeGreaterThanOrEqual( 0 );
					expect( outer.x + outer.width, label ).toBeLessThanOrEqual( viewport.width );
					expect( outer.y + outer.height, label ).toBeLessThanOrEqual( viewport.height );
					expect( inner.x, label ).toBeGreaterThanOrEqual( outer.x );
					expect( inner.x + inner.width, label ).toBeLessThanOrEqual( outer.x + outer.width );
				} ).toPass( { timeout: 2000 } );
				expect( await popover.evaluate( ( element ) => element.scrollWidth <= element.clientWidth ), `${ label }: no sideways scrolling` ).toBe( true );
				// The text keeps room below the image on a short screen.
				expect( ( await box( image ) ).height, label ).toBeLessThanOrEqual( viewport.height * 0.4 + 1 );
				await page.keyboard.press( 'Escape' );
			}
		} );
	}
} );
