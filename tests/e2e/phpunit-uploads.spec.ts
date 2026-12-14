import { spawnSync } from 'node:child_process';
import { expect, test } from './helpers';

/**
 * PHPUnit runs on the tests site, whose database is rolled back after each
 * test; its uploaded files must go too. These tests run PHPUnit on the test
 * classes of tests/fixtures/phpunit, which are in none of its suites.
 */
const pluginDir = 'wp-content/plugins/dotnote-for-acf';
const fixturesDir = `${ pluginDir }/tests/fixtures`;

// Named like the files the tests upload, but there before they run.
const olderFile = `wp-content/uploads/hotspot-photo-${ Date.now() }.jpg`;

/**
 * Runs a command in one of wp-env's containers, in the WordPress folder.
 *
 * @param container `cli` for the development site, `tests-cli` for the tests site.
 * @param args      Command and arguments.
 */
function run( container: 'cli' | 'tests-cli', ...args: string[] ): { status: number | null; stdout: string; output: string } {
	const { status, stdout, stderr } = spawnSync( 'npx', [ 'wp-env', 'run', container, ...args ], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 } );
	return { status, stdout, output: stdout + stderr };
}

/**
 * Runs a command that must succeed, and returns what it printed.
 *
 * @param container wp-env container.
 * @param args      Command and arguments.
 */
function runOk( container: 'cli' | 'tests-cli', ...args: string[] ): string {
	const { status, stdout, output } = run( container, ...args );
	expect( status, output ).toBe( 0 );
	return stdout;
}

/**
 * The files in a site's uploads folder, sorted; none when it has no folder yet.
 *
 * @param container wp-env container.
 */
function uploads( container: 'cli' | 'tests-cli' ): string[] {
	return runOk( container, 'find', 'wp-content', '-path', 'wp-content/plugins', '-prune', '-o', '-path', 'wp-content/uploads/*', '-type', 'f', '-print' )
		.split( /\r?\n/ )
		.filter( ( line ) => line.startsWith( 'wp-content/uploads/' ) )
		.sort();
}

/**
 * The files added to the tests site since an earlier list. Deletes those a
 * test here may have left, by name: others may come from someone using the
 * site.
 *
 * @param before Files there were.
 * @param ours   Matches the names of the test's files.
 */
function takeAdded( before: string[], ours: RegExp ): string[] {
	const added = uploads( 'tests-cli' ).filter( ( file ) => ! before.includes( file ) );
	const left = added.filter( ( file ) => ours.test( file ) );
	if ( left.length ) {
		runOk( 'tests-cli', 'rm', '-f', ...left );
	}
	return added;
}

/**
 * Runs PHPUnit on a test class of tests/fixtures/phpunit.
 *
 * @param name Test class.
 */
function phpunit( name: string ) {
	return run( 'tests-cli', `--env-cwd=${ pluginDir }`, 'vendor/bin/phpunit', `tests/fixtures/phpunit/${ name }.php` );
}

test.describe( 'Files uploaded by PHPUnit tests', () => {
	test.beforeAll( () => {
		runOk( 'tests-cli', 'mkdir', '-p', 'wp-content/uploads' );
		runOk( 'tests-cli', 'cp', `${ fixturesDir }/hotspot-photo.jpg`, olderFile );
	} );

	test.afterAll( () => {
		runOk( 'tests-cli', 'rm', '-f', olderFile );
	} );

	test( 'are deleted when a test fails, and no other file is', () => {
		const testsSite = uploads( 'tests-cli' );
		const developmentSite = uploads( 'cli' );
		expect( testsSite ).toContain( olderFile );

		const { status, output } = phpunit( 'FailingUploadTest' );
		const added = takeAdded( testsSite, /\/hotspot-photo[^/]*\.jpg$/ );

		expect( output ).toContain( 'Failed on purpose after the upload.' );
		expect( output ).not.toContain( 'left files in the uploads folder' );
		expect( status ).not.toBe( 0 );
		expect( added ).toEqual( [] );
		expect( uploads( 'tests-cli' ) ).toEqual( testsSite );
		expect( uploads( 'cli' ) ).toEqual( developmentSite );
	} );

	test( 'fail the run when a passing test leaves them behind', () => {
		const before = uploads( 'tests-cli' );

		const { status, output } = phpunit( 'StrayUploadTest' );
		const added = takeAdded( before, /\/dotnote-stray-upload(-\d+)?\.txt$/ );

		expect( output ).toContain( 'OK (1 test' );
		expect( output ).toContain( 'left files in the uploads folder' );
		expect( added ).toHaveLength( 1 );
		expect( output ).toContain( added[ 0 ] );
		expect( output ).not.toContain( olderFile );
		expect( status ).not.toBe( 0 );
	} );
} );
