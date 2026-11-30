import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from './helpers';

/**
 * What goes to WordPress.org: readme.txt and the distributable zip. These
 * check files, not a browser; Plugin Check (`npm run plugin-check`) also
 * validates readme.txt against the WordPress.org readme rules.
 */
const root = join( __dirname, '..', '..' );
const readme = readFileSync( join( root, 'readme.txt' ), 'utf8' );
const mainFile = readFileSync( join( root, 'hotspot-field-for-acf.php' ), 'utf8' );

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
		expect( readme.startsWith( '=== Hotspot Field for ACF ===\n' ) ).toBe( true );
		expect( header( readme, 'Requires at least' ) ).toBe( '6.8' );
		expect( header( readme, 'Tested up to' ) ).toBe( '7.1' );
		expect( header( readme, 'Requires PHP' ) ).toBe( '8.3' );
		expect( header( readme, 'Stable tag' ) ).toBe( '1.0.0' );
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
	} );

	test( 'has every section the WordPress.org page needs', () => {
		expect( sections() ).toEqual( [ 'Description', 'Installation', 'Usage', 'Frequently Asked Questions', 'Screenshots', 'Changelog', 'Upgrade Notice' ] );
		expect( readme ).toMatch( /^= 1\.0\.0 =$/m );
	} );

	test( 'shows the shortcode and both PHP functions, in a repeater and a block template', () => {
		expect( readme ).toContain( '[hotspot_field name="hotspots"]' );
		expect( readme ).toMatch( /\[hotspot_field name="hotspots" post_id="\d+" size="[a-z_]+"\]/ );
		expect( readme ).toContain( "hotspot_field_render( 'hotspots' )" );
		expect( readme ).toMatch( /have_rows\( 'rooms' \)[\s\S]*hotspot_field_render_hotspots\(/ );
		expect( readme ).toMatch( /= hotspot_field_render_hotspots\(\) in a block template =\n[\s\S]*?hotspot_field_render_hotspots\(/ );
		expect( readme ).toContain( "get_field( 'hotspots' ) ?: array()" );
		expect( readme ).toContain( 'hotspotfield:open' );
		expect( readme ).toContain( '--hotspot-field-marker-color' );
	} );

	test( 'lists every CSS custom property of the frontend stylesheet', () => {
		const css = readFileSync( join( root, 'assets/css/hotspot-field.css' ), 'utf8' );
		const properties = new Set( [ ...css.matchAll( /var\((--hotspot-field-[a-z-]+)/g ) ].map( ( match ) => match[ 1 ] ) );
		expect( properties.size ).toBeGreaterThan( 0 );
		for ( const property of properties ) {
			expect( readme, `readme.txt documents ${ property }` ).toContain( `\`${ property }\`` );
		}
	} );

	test( 'names the contributors and the author', () => {
		expect( header( readme, 'Contributors' ) ).toBeTruthy();
		expect( header( mainFile, 'Author' ) ).toBeTruthy();
		expect( header( mainFile, 'Author URI' ) ).toMatch( /^https:\/\/\S+$/ );
		expect( () => new URL( header( mainFile, 'Author URI' )! ) ).not.toThrow();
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

test.describe( 'distributable zip', () => {
	let files: string[];

	test.beforeAll( () => {
		execFileSync( 'bash', [ join( root, 'scripts/build.sh' ), '--zip' ], { cwd: root, stdio: 'ignore' } );
		files = execFileSync( 'unzip', [ '-Z1', join( root, 'build/hotspot-field-for-acf.zip' ) ], { encoding: 'utf8' } )
			.split( '\n' )
			.filter( Boolean );
	} );

	test( 'holds the plugin in a hotspot-field-for-acf folder', () => {
		for ( const file of [
			'hotspot-field-for-acf/hotspot-field-for-acf.php',
			'hotspot-field-for-acf/readme.txt',
			'hotspot-field-for-acf/includes/functions.php',
			'hotspot-field-for-acf/assets/css/hotspot-field.css',
			'hotspot-field-for-acf/assets/js/hotspot-field.js',
			'hotspot-field-for-acf/assets/js/editor.js',
		] ) {
			expect( files ).toContain( file );
		}
		expect( files.every( ( file ) => file.startsWith( 'hotspot-field-for-acf/' ) ) ).toBe( true );
	} );

	test( 'leaves out development files', () => {
		const top = new Set( files.map( ( file ) => file.split( '/' )[ 1 ] ).filter( Boolean ) );
		expect( [ ...top ].sort() ).toEqual( [ 'assets', 'hotspot-field-for-acf.php', 'includes', 'readme.txt' ] );
	} );
} );
