import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from './helpers';

/**
 * What goes to WordPress.org: readme.txt and the distributable zip. These
 * check files, not a browser; Plugin Check (`npm run plugin-check`) also
 * validates readme.txt against the WordPress.org readme rules.
 */
const root = join( __dirname, '..', '..' );
const readme = readFileSync( join( root, 'readme.txt' ), 'utf8' );
const mainFile = readFileSync( join( root, 'dotnote-for-acf.php' ), 'utf8' );

/**
 * A `Name: value` header of readme.txt or of the main plugin file.
 *
 * @param text Header block.
 * @param name Header name.
 */
function header( text: string, name: string ): string | undefined {
	return text.match( new RegExp( `^[\\s*]*${ name }:[ \\t]*(.+)$`, 'm' ) )?.[ 1 ].trim();
}

/**
 * The `== Section ==` headings of readme.txt, in order.
 */
function sections(): string[] {
	return [ ...readme.matchAll( /^== (.+) ==$/gm ) ].map( ( match ) => match[ 1 ] );
}

test.describe( 'readme.txt', () => {
	test( 'declares the supported versions and the stable tag', () => {
		expect( readme.startsWith( '=== Dotnote for ACF ===\n' ) ).toBe( true );
		expect( header( readme, 'Requires at least' ) ).toBe( '6.8' );
		expect( header( readme, 'Tested up to' ) ).toBe( '7.2' );
		expect( header( readme, 'Requires PHP' ) ).toBe( '8.3' );
		expect( header( readme, 'Stable tag' ) ).toBe( '1.0.1' );
		expect( header( readme, 'License' ) ).toBe( 'GPLv2 or later' );
	} );

	test( 'agrees with the main plugin file', () => {
		expect( header( readme, 'Stable tag' ) ).toBe( header( mainFile, 'Version' ) );
		expect( header( readme, 'Requires at least' ) ).toBe( header( mainFile, 'Requires at least' ) );
		expect( header( readme, 'Requires PHP' ) ).toBe( header( mainFile, 'Requires PHP' ) );
		expect( header( readme, 'License' ) ).toBe( header( mainFile, 'License' ) );
		expect( mainFile ).toMatch( /const MINIMUM_ACF_VERSION = '6\.6';/ );
		expect( readme ).toContain( 'Advanced Custom Fields (or ACF Pro) 6.6 or later' );
	} );

	test( 'has a short description within the 150 characters WordPress.org shows', () => {
		// The first paragraph after the headers.
		const short = readme.split( '\n\n' )[ 1 ].trim();
		expect( short.length ).toBeGreaterThan( 0 );
		expect( short.length ).toBeLessThanOrEqual( 150 );
		expect( short ).not.toMatch( /^==/ );
		expect( header( mainFile, 'Description' ) ).toBe( short );
	} );

	test( 'names the plugin Dotnote for ACF and states it is not affiliated with ACF', () => {
		expect( header( mainFile, 'Plugin Name' ) ).toBe( 'Dotnote for ACF' );
		expect( header( mainFile, 'Text Domain' ) ).toBe( 'dotnote-for-acf' );
		expect( header( readme, 'Tags' ) ).toContain( 'interactive image' );
		const description = readme.match( /^== Description ==\n([\s\S]*?)(?=^== )/m )?.[ 1 ] ?? '';
		expect( description.trim().startsWith( 'Dotnote for ACF adds a **Hotspot** field type to Advanced Custom Fields (ACF).' ) ).toBe( true );
		expect( description ).toContain( 'Dotnote is an independent plugin and is not affiliated with or endorsed by Advanced Custom Fields or WP Engine.' );
	} );

	test( 'has every section the WordPress.org page needs', () => {
		expect( sections() ).toEqual( [ 'Description', 'Installation', 'Usage', 'Frequently Asked Questions', 'Screenshots', 'Changelog', 'Upgrade Notice' ] );
	} );

	test( 'has a Changelog and an Upgrade Notice entry for the stable version', () => {
		const version = header( readme, 'Stable tag' );
		for ( const name of [ 'Changelog', 'Upgrade Notice' ] ) {
			const section = readme.split( `\n== ${ name } ==\n` )[ 1 ].split( /^== /m )[ 0 ];
			expect( section.trim().split( '\n' )[ 0 ], name ).toBe( `= ${ version } =` );
		}
	} );

	test( 'shows the shortcode and both PHP functions, in a repeater and a block template', () => {
		expect( readme ).toContain( '[dotnote name="hotspots"]' );
		expect( readme ).toMatch( /\[dotnote name="hotspots" post_id="\d+" size="[a-z_]+"\]/ );
		expect( readme ).toContain( "dotnote_render( 'hotspots' )" );
		expect( readme ).toMatch( /have_rows\( 'rooms' \)[\s\S]*dotnote_render_hotspots\(/ );
		expect( readme ).toMatch( /= dotnote_render_hotspots\(\) in a block template =\n[\s\S]*?dotnote_render_hotspots\(/ );
		expect( readme ).toContain( "get_field( 'hotspots' ) ?: array()" );
		expect( readme ).toContain( 'dotnote:open' );
		expect( readme ).toContain( '--dotnote-marker-color' );
	} );

	test( 'lists every CSS custom property of the frontend stylesheet', () => {
		const css = readFileSync( join( root, 'assets/css/dotnote.css' ), 'utf8' );
		const properties = new Set( [ ...css.matchAll( /var\((--dotnote-[a-z-]+)/g ) ].map( ( match ) => match[ 1 ] ) );
		expect( properties.size ).toBeGreaterThan( 0 );
		for ( const property of properties ) {
			expect( readme, `readme.txt documents ${ property }` ).toContain( `\`${ property }\`` );
		}
	} );

	test( 'names the contributors and the author', () => {
		expect( header( readme, 'Contributors' ) ).toBe( 'toms15' );
		expect( header( mainFile, 'Author' ) ).toBe( 'Tommaso Costantini' );
		expect( header( mainFile, 'Author URI' ) ).toBe( 'https://github.com/Toms15' );
	} );

	test( 'has a committed screenshot for each caption', () => {
		const section = readme.match( /^== Screenshots ==\n([\s\S]*?)(?=^== )/m )?.[ 1 ] ?? '';
		const numbers = [ ...section.matchAll( /^(\d+)\. /gm ) ].map( ( match ) => Number( match[ 1 ] ) );
		expect( numbers ).toEqual( numbers.map( ( _, index ) => index + 1 ) );
		for ( const number of numbers ) {
			expect( existsSync( join( root, '.wordpress-org', `screenshot-${ number }.png` ) ), `.wordpress-org/screenshot-${ number }.png exists` ).toBe( true );
		}
	} );
} );

/**
 * Width and height of a PNG, read from its IHDR chunk.
 *
 * @param file Absolute path of the PNG.
 */
function pngSize( file: string ): { width: number; height: number } {
	const bytes = readFileSync( file );
	expect( bytes.subarray( 0, 8 ).equals( Buffer.from( [ 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a ] ) ), `${ file } is a PNG` ).toBe( true );
	expect( bytes.subarray( 12, 16 ).toString( 'ascii' ) ).toBe( 'IHDR' );
	return { width: bytes.readUInt32BE( 16 ), height: bytes.readUInt32BE( 20 ) };
}

test.describe( 'WordPress.org assets', () => {
	const assets = join( root, '.wordpress-org' );

	test( 'has the icon and the banner in both sizes WordPress.org uses', () => {
		for ( const [ name, width, height ] of [
			[ 'icon-128x128.png', 128, 128 ],
			[ 'icon-256x256.png', 256, 256 ],
			[ 'banner-772x250.png', 772, 250 ],
			[ 'banner-1544x500.png', 1544, 500 ],
		] as const ) {
			const file = join( assets, name );
			expect( existsSync( file ), `.wordpress-org/${ name } exists` ).toBe( true );
			expect( pngSize( file ), `.wordpress-org/${ name } size` ).toEqual( { width, height } );
		}
	} );

	test( 'has a square SVG icon', () => {
		const svg = readFileSync( join( assets, 'icon.svg' ), 'utf8' );
		const svgTag = svg.match( /<svg\b[^>]*>/ )?.[ 0 ] ?? '';
		expect( svgTag ).toMatch( /\bviewBox="0 0 (\d+) \1"/ );
	} );

	test( 'has an SVG icon with no scripts, external references or embedded rasters', () => {
		const svg = readFileSync( join( assets, 'icon.svg' ), 'utf8' );
		expect( svg ).not.toMatch( /<script\b/i );
		expect( svg ).not.toMatch( /<foreignObject\b/i );
		expect( svg, 'no on* event handler attributes' ).not.toMatch( /\son[a-z]+\s*=/i );
		expect( svg, 'no href or xlink:href' ).not.toMatch( /\bhref\s*=/i );
		expect( svg, 'no embedded rasters' ).not.toMatch( /<image\b|data:/i );
		expect( svg ).not.toMatch( /@import/i );
		// url() may only point at a fragment of this file, such as a gradient.
		for ( const [ , target ] of svg.matchAll( /url\(\s*['"]?([^'")]*)/gi ) ) {
			expect( target, `url(${ target }) is local` ).toMatch( /^#/ );
		}
	} );
} );

test.describe( 'distributable zip', () => {
	let files: string[];

	test.beforeAll( () => {
		execFileSync( 'bash', [ join( root, 'scripts/build.sh' ), '--zip' ], { cwd: root, stdio: 'ignore' } );
		files = execFileSync( 'unzip', [ '-Z1', join( root, 'build/dotnote-for-acf.zip' ) ], { encoding: 'utf8' } )
			.split( '\n' )
			.filter( Boolean );
	} );

	test( 'holds the plugin in a dotnote-for-acf folder', () => {
		for ( const file of [
			'dotnote-for-acf/dotnote-for-acf.php',
			'dotnote-for-acf/readme.txt',
			'dotnote-for-acf/includes/functions.php',
			'dotnote-for-acf/assets/css/dotnote.css',
			'dotnote-for-acf/assets/js/dotnote.js',
			'dotnote-for-acf/assets/js/editor.js',
		] ) {
			expect( files ).toContain( file );
		}
		expect( files.every( ( file ) => file.startsWith( 'dotnote-for-acf/' ) ) ).toBe( true );
	} );

	test( 'leaves out development files', () => {
		const top = new Set( files.map( ( file ) => file.split( '/' )[ 1 ] ).filter( Boolean ) );
		expect( [ ...top ].sort() ).toEqual( [ 'assets', 'dotnote-for-acf.php', 'includes', 'readme.txt' ] );
	} );

	test( 'ships no placeholder left to fill in', () => {
		const texts = files.filter( ( file ) => /\.(php|txt|js|css|json|svg)$/.test( file ) );
		expect( texts ).toContain( 'dotnote-for-acf/readme.txt' );
		for ( const file of texts ) {
			const text = readFileSync( join( root, 'build', file ), 'utf8' );
			expect( text, file ).not.toMatch( /[A-Z]+_PLACEHOLDER\b|\.invalid\b/ );
		}
	} );

	test( 'leaves out the WordPress.org assets', () => {
		// Only the plugin root is checked by name: plugin images deeper in, such
		// as assets/img/icon-pin.svg, may share a WordPress.org asset's prefix.
		const wporgNames = readdirSync( join( root, '.wordpress-org' ) );
		expect( wporgNames.length ).toBeGreaterThan( 0 );
		expect( files.filter( ( file ) => file.startsWith( 'dotnote-for-acf/.wordpress-org/' ) ) ).toEqual( [] );
		const rootFiles = files.map( ( file ) => file.replace( /^dotnote-for-acf\//, '' ) ).filter( ( file ) => file && ! file.includes( '/' ) );
		expect( rootFiles.filter( ( file ) => wporgNames.includes( file ) || /^(icon|banner|screenshot)-[^/]*\.(png|jpe?g|gif|svg)$|^icon\.svg$/.test( file ) ) ).toEqual( [] );
	} );
} );
