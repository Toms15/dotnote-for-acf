import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse } from 'yaml';
import { expect, test } from './helpers';

/**
 * The WordPress.org release: the tag/version check
 * (scripts/release-check.mjs), the SVN publishing script
 * (scripts/wporg-svn.sh, run against a local SVN repository standing in for
 * plugins.svn.wordpress.org) and the deploy workflow that ties them together.
 * These check files and scripts, not a browser.
 */
const root = join( __dirname, '..', '..' );
const releaseCheck = join( root, 'scripts/release-check.mjs' );
const wporgSvn = join( root, 'scripts/wporg-svn.sh' );
const mainFile = readFileSync( join( root, 'hotspot-field-for-acf.php' ), 'utf8' );
const readme = readFileSync( join( root, 'readme.txt' ), 'utf8' );
const version = mainFile.match( /^[\s*]*Version:[ \t]*(\S+)/m )![ 1 ];

/**
 * Runs a command and returns its exit status and output, without throwing.
 *
 * @param command Program.
 * @param args    Arguments.
 * @param env     Extra environment variables.
 */
function run( command: string, args: string[], env: Record< string, string > = {} ) {
	// GITHUB_ACTIONS would turn error lines into annotations: keep them plain.
	const { GITHUB_ACTIONS: _, SVN_USERNAME: __, SVN_PASSWORD: ___, ...base } = process.env;
	const result = spawnSync( command, args, { cwd: root, encoding: 'utf8', env: { ...base, ...env } } );
	return { status: result.status, output: `${ result.stdout }${ result.stderr }` };
}

test.describe( 'release check', () => {
	let fixture: string;

	/**
	 * Writes a plugin root with the main file and readme.txt, each optionally
	 * edited.
	 *
	 * @param editMain   Change to the main plugin file.
	 * @param editReadme Change to readme.txt.
	 */
	function pluginRoot( editMain = ( text: string ) => text, editReadme = ( text: string ) => text ): string {
		rmSync( fixture, { recursive: true, force: true } );
		mkdirSync( fixture );
		writeFileSync( join( fixture, 'hotspot-field-for-acf.php' ), editMain( mainFile ) );
		writeFileSync( join( fixture, 'readme.txt' ), editReadme( readme ) );
		return fixture;
	}

	test.beforeAll( () => {
		fixture = join( mkdtempSync( join( tmpdir(), 'hotspot-release-check-' ) ), 'plugin' );
	} );

	test( 'passes when the tag matches the Version header, the VERSION constant and the Stable tag', () => {
		expect( readme ).toMatch( new RegExp( `^Stable tag: ${ version.replace( /\./g, '\\.' ) }$`, 'm' ) );
		expect( mainFile ).toContain( `const VERSION             = '${ version }';` );
		const result = run( 'node', [ releaseCheck, version ] );
		expect( result.output ).toContain( `Tag ${ version } matches` );
		expect( result.status ).toBe( 0 );
	} );

	test( 'fails, naming the tag and the file, for a tag other than the plugin version', () => {
		const result = run( 'node', [ releaseCheck, '9.9.9' ] );
		expect( result.status ).toBe( 1 );
		expect( result.output ).toContain( `Tag "9.9.9" does not match the Version header of hotspot-field-for-acf.php: "${ version }".` );
		expect( result.output ).toContain( `Tag "9.9.9" does not match the Stable tag of readme.txt: "${ version }".` );
	} );

	test( 'fails when only the readme Stable tag lags behind', () => {
		const dir = pluginRoot( undefined, ( text ) => text.replace( /^Stable tag: .*$/m, 'Stable tag: 0.9.0' ) );
		const result = run( 'node', [ releaseCheck, `--root=${ dir }`, version ] );
		expect( result.status ).toBe( 1 );
		expect( result.output ).toContain( `Tag "${ version }" does not match the Stable tag of readme.txt: "0.9.0".` );
		expect( result.output ).not.toContain( 'hotspot-field-for-acf.php:' );
	} );

	test( 'fails when only the plugin Version header lags behind', () => {
		const dir = pluginRoot( ( text ) => text.replace( /^( \* Version:\s+).*$/m, '$10.9.0' ) );
		const result = run( 'node', [ releaseCheck, `--root=${ dir }`, version ] );
		expect( result.status ).toBe( 1 );
		expect( result.output ).toContain( `Tag "${ version }" does not match the Version header of hotspot-field-for-acf.php: "0.9.0".` );
		expect( result.output ).not.toContain( 'readme.txt:' );
	} );

	test( 'fails when only the VERSION constant lags behind', () => {
		const dir = pluginRoot( ( text ) => text.replace( /^const VERSION(\s*)= '.*';$/m, "const VERSION$1= '0.9.0';" ) );
		const result = run( 'node', [ releaseCheck, `--root=${ dir }`, version ] );
		expect( result.status ).toBe( 1 );
		expect( result.output ).toContain( `Tag "${ version }" does not match the VERSION constant of hotspot-field-for-acf.php: "0.9.0".` );
	} );

	test( 'fails when the Stable tag is missing', () => {
		const dir = pluginRoot( undefined, ( text ) => text.replace( /^Stable tag: .*\n/m, '' ) );
		const result = run( 'node', [ releaseCheck, `--root=${ dir }`, version ] );
		expect( result.status ).toBe( 1 );
		expect( result.output ).toContain( 'Could not find the Stable tag of readme.txt.' );
	} );

	test( 'rejects tags that are not MAJOR.MINOR.PATCH', () => {
		for ( const tag of [ `v${ version }`, '1.0', '1.0.0-beta' ] ) {
			const dir = pluginRoot( ( text ) => text.replaceAll( version, tag ), ( text ) => text.replaceAll( version, tag ) );
			const result = run( 'node', [ releaseCheck, `--root=${ dir }`, tag ] );
			expect( result.status, tag ).toBe( 1 );
			expect( result.output ).toContain( `Tag "${ tag }" is not a version tag` );
		}
	} );
} );

/**
 * Files of a directory tree, relative to it, sorted; `.svn` folders skipped.
 *
 * @param dir Directory.
 */
function filesIn( dir: string ): string[] {
	return readdirSync( dir, { recursive: true, withFileTypes: true } )
		.filter( ( entry ) => entry.isFile() )
		.map( ( entry ) => join( entry.parentPath, entry.name ).slice( dir.length + 1 ) )
		.filter( ( file ) => ! file.split( '/' ).includes( '.svn' ) )
		.sort();
}

/**
 * Files under a path of an SVN repository, relative to it, sorted.
 *
 * @param url Repository URL.
 */
function svnFiles( url: string ): string[] {
	return execFileSync( 'svn', [ 'list', '--recursive', url ], { encoding: 'utf8' } )
		.split( '\n' )
		.filter( ( line ) => line && ! line.endsWith( '/' ) )
		.sort();
}

const hasSvn = spawnSync( 'svn', [ '--version', '--quiet' ] ).status === 0 && spawnSync( 'svnadmin', [ '--version', '--quiet' ] ).status === 0;

test.describe( 'publishing to the WordPress.org SVN repository', () => {
	// CI installs Subversion; locally a missing svn skips these.
	test.skip( ! hasSvn && ! process.env.CI, 'Subversion (svn, svnadmin) is not installed.' );

	const username = 'deploy-user-7c1e';
	const password = 'deploy-password-4f9a2b';
	const credentials = { SVN_USERNAME: username, SVN_PASSWORD: password };
	const zip = join( root, 'build/hotspot-field-for-acf.zip' );
	let work: string;
	let repo: string;
	let distributable: string[];

	test.beforeAll( () => {
		execFileSync( 'bash', [ join( root, 'scripts/build.sh' ), '--zip' ], { cwd: root, stdio: 'ignore' } );
		distributable = execFileSync( 'unzip', [ '-Z1', zip ], { encoding: 'utf8' } )
			.split( '\n' )
			.filter( ( line ) => line && ! line.endsWith( '/' ) )
			.map( ( line ) => line.replace( /^hotspot-field-for-acf\//, '' ) )
			.sort();

		// A repository as WordPress.org sets it up, after an earlier release
		// that shipped a file and a screenshot this release no longer has,
		// and a readme.txt that was executable then.
		work = mkdtempSync( join( tmpdir(), 'hotspot-wporg-svn-' ) );
		repo = `file://${ join( work, 'repo' ) }`;
		execFileSync( 'svnadmin', [ 'create', join( work, 'repo' ) ] );
		execFileSync( 'svn', [ 'mkdir', '--quiet', '--message', 'Set up', `${ repo }/trunk`, `${ repo }/tags`, `${ repo }/assets` ] );
		const seed = join( work, 'seed' );
		execFileSync( 'svn', [ 'checkout', '--quiet', repo, seed ] );
		writeFileSync( join( seed, 'trunk/removed-in-this-release.php' ), '<?php\n' );
		writeFileSync( join( seed, 'trunk/readme.txt' ), 'Earlier readme\n', { mode: 0o755 } );
		copyFileSync( join( root, '.wordpress-org/screenshot-1.png' ), join( seed, 'assets/screenshot-99.png' ) );
		execFileSync( 'svn', [ 'add', '--quiet', join( seed, 'trunk/removed-in-this-release.php' ), join( seed, 'trunk/readme.txt' ), join( seed, 'assets/screenshot-99.png' ) ] );
		execFileSync( 'svn', [ 'propset', '--quiet', 'svn:executable', '*', join( seed, 'trunk/readme.txt' ) ] );
		execFileSync( 'svn', [ 'commit', '--quiet', '--message', 'Earlier release', seed ] );
	} );

	test.afterAll( () => {
		if ( work ) {
			rmSync( work, { recursive: true, force: true } );
		}
	} );

	test( 'a dry run lists what would go to trunk, the tag and assets, and commits nothing', () => {
		const before = svnFiles( repo );
		const result = run( 'bash', [ wporgSvn, 'prepare', zip, repo, version, join( work, 'dry-run' ) ] );
		expect( result.output ).toContain( `Prepared release ${ version }` );
		expect( result.status ).toBe( 0 );

		expect( result.output ).toMatch( /^A\s+.*trunk\/hotspot-field-for-acf\.php$/m );
		expect( result.output ).toMatch( /^D\s+.*trunk\/removed-in-this-release\.php$/m );
		expect( result.output ).toMatch( /^D\s+.*assets\/screenshot-99\.png$/m );
		expect( result.output ).toMatch( new RegExp( `^A\\s+\\+?\\s*tags/${ version.replace( /\./g, '\\.' ) }$`, 'm' ) );
		for ( const file of [ ...distributable, ...readdirSync( join( root, '.wordpress-org' ) ) ] ) {
			expect( result.output ).toMatch( new RegExp( `^${ file.replace( /[.*+?^${}()|[\]\\]/g, '\\$&' ) }$`, 'm' ) );
		}

		expect( filesIn( join( work, 'dry-run/trunk' ) ) ).toEqual( distributable );
		expect( filesIn( join( work, 'dry-run/tags', version ) ) ).toEqual( distributable );
		expect( svnFiles( repo ) ).toEqual( before );
	} );

	test( 'deploys exactly the distributable zip to trunk and the tag, and .wordpress-org to assets', () => {
		const prepared = run( 'bash', [ wporgSvn, 'prepare', zip, repo, version, join( work, 'release' ) ] );
		expect( prepared.status, prepared.output ).toBe( 0 );
		const committed = run( 'bash', [ wporgSvn, 'commit', join( work, 'release' ), version ], credentials );
		expect( committed.status, committed.output ).toBe( 0 );

		expect( svnFiles( `${ repo }/trunk` ) ).toEqual( distributable );
		expect( svnFiles( `${ repo }/tags/${ version }` ) ).toEqual( distributable );
		expect( svnFiles( `${ repo }/assets` ) ).toEqual( filesIn( join( root, '.wordpress-org' ) ) );
		for ( const file of distributable ) {
			expect( execFileSync( 'svn', [ 'cat', `${ repo }/tags/${ version }/${ file }` ] ).equals( readFileSync( join( root, 'build/hotspot-field-for-acf', file ) ) ), file ).toBe( true );
		}

		const mimeType = ( file: string ) => execFileSync( 'svn', [ 'propget', 'svn:mime-type', `${ repo }/assets/${ file }` ], { encoding: 'utf8' } ).trim();
		expect( mimeType( 'icon-256x256.png' ) ).toBe( 'image/png' );
		expect( mimeType( 'icon.svg' ) ).toBe( 'image/svg+xml' );
		expect( prepared.output ).not.toContain( 'binary mime-type' );

		// readme.txt is no longer executable, in trunk or the tag.
		for ( const path of [ 'trunk', `tags/${ version }` ] ) {
			expect( execFileSync( 'svn', [ 'proplist', `${ repo }/${ path }/readme.txt` ], { encoding: 'utf8' } ), path ).not.toContain( 'svn:executable' );
		}

		for ( const output of [ prepared.output, committed.output ] ) {
			expect( output ).not.toContain( password );
			expect( output ).not.toContain( username );
		}
	} );

	test( 'refuses to overwrite a tag that already exists', () => {
		// The previous test releases this version; on a retry of this test
		// alone, release it here.
		if ( ! svnFiles( `${ repo }/tags` ).some( ( file ) => file.startsWith( `${ version }/` ) ) ) {
			expect( run( 'bash', [ wporgSvn, 'prepare', zip, repo, version, join( work, 'first' ) ] ).status ).toBe( 0 );
			expect( run( 'bash', [ wporgSvn, 'commit', join( work, 'first' ), version ], credentials ).status ).toBe( 0 );
		}
		const result = run( 'bash', [ wporgSvn, 'prepare', zip, repo, version, join( work, 'again' ) ] );
		expect( result.status ).toBe( 1 );
		expect( result.output ).toContain( `Tag ${ version } already exists` );
	} );

	test( 'stops before touching SVN when the version does not match the distributable', () => {
		const result = run( 'bash', [ wporgSvn, 'prepare', zip, repo, '9.9.9', join( work, 'mismatch' ) ] );
		expect( result.status ).toBe( 1 );
		expect( result.output ).toContain( 'Tag "9.9.9" does not match the Version header of hotspot-field-for-acf.php' );
		expect( existsSync( join( work, 'mismatch' ) ) ).toBe( false );
	} );

	test( 'refuses to commit without credentials, and prints none', () => {
		for ( const env of [ {}, { SVN_USERNAME: username }, { SVN_PASSWORD: password } ] ) {
			const result = run( 'bash', [ wporgSvn, 'commit', join( work, 'dry-run' ), version ], env );
			expect( result.status ).toBe( 1 );
			expect( result.output ).toMatch( /SVN_(USERNAME|PASSWORD) is not set/ );
			expect( result.output ).not.toContain( password );
		}
	} );
} );

test.describe( 'releasing only commits on main', () => {
	const requireOnMain = join( root, 'scripts/require-on-main.sh' );
	let clone: string;

	/**
	 * Runs git in the clone.
	 *
	 * @param args Arguments.
	 */
	function git( ...args: string[] ): string {
		return execFileSync( 'git', [ '-C', clone, '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', ...args ], { encoding: 'utf8' } ).trim();
	}

	/**
	 * Runs the script in the clone.
	 *
	 * @param args Arguments.
	 */
	function check( ...args: string[] ) {
		const { GITHUB_ACTIONS: _, ...env } = process.env;
		const result = spawnSync( 'bash', [ requireOnMain, ...args ], { cwd: clone, encoding: 'utf8', env } );
		return { status: result.status, output: `${ result.stdout }${ result.stderr }` };
	}

	test.beforeAll( () => {
		// A clone whose origin/main has two commits, and a branch off it with
		// one more that never reached main.
		clone = mkdtempSync( join( tmpdir(), 'hotspot-require-on-main-' ) );
		git( 'init', '--quiet', '--initial-branch=main' );
		git( 'commit', '--quiet', '--allow-empty', '--message', 'First' );
		git( 'tag', '1.0.0' );
		git( 'commit', '--quiet', '--allow-empty', '--message', 'Second' );
		git( 'update-ref', 'refs/remotes/origin/main', 'main' );
		git( 'checkout', '--quiet', '-b', 'feature' );
		git( 'commit', '--quiet', '--allow-empty', '--message', 'Not merged' );
		git( 'tag', '--annotate', '--message', 'Release', '1.0.1' );
	} );

	test.afterAll( () => {
		if ( clone ) {
			rmSync( clone, { recursive: true, force: true } );
		}
	} );

	test( 'passes for a tagged commit on main, and for the tip of main', () => {
		for ( const target of [ '1.0.0', git( 'rev-parse', 'main' ) ] ) {
			const result = check( target, 'origin/main' );
			expect( result.output, target ).toContain( 'is on origin/main.' );
			expect( result.status, target ).toBe( 0 );
		}
	} );

	test( 'fails, naming the commit, for a tag on a commit that is not on main', () => {
		const result = check( '1.0.1' );
		expect( result.status ).toBe( 1 );
		expect( result.output ).toContain( `Commit ${ git( 'rev-parse', '1.0.1^{commit}' ) } is not on origin/main: tag a commit that was merged to main.` );
	} );

	test( 'fails clearly when main or the commit is missing', () => {
		const noMain = check( '1.0.0', 'origin/missing' );
		expect( noMain.status ).toBe( 1 );
		expect( noMain.output ).toContain( 'Cannot find origin/missing: fetch the full history' );
		const noCommit = check( '9.9.9' );
		expect( noCommit.status ).toBe( 1 );
		expect( noCommit.output ).toContain( 'Cannot find the commit 9.9.9.' );
	} );
} );

test.describe( 'deploy workflow', () => {
	type Step = { name?: string; uses?: string; run?: string; if?: string; env?: Record< string, string >; with?: Record< string, unknown > };
	const source = readFileSync( join( root, '.github/workflows/deploy.yml' ), 'utf8' );
	const workflow = parse( source );
	const jobs = Object.values( workflow.jobs ) as { env?: Record< string, string >; environment?: string; steps: Step[] }[];
	const steps = jobs.flatMap( ( job ) => job.steps );

	test( 'runs on version tags, and by hand as a dry run, only', () => {
		expect( Object.keys( workflow.on ).sort() ).toEqual( [ 'push', 'workflow_dispatch' ] );
		expect( workflow.on.push ).toEqual( { tags: [ '[0-9]+.[0-9]+.[0-9]+' ] } );
	} );

	test( 'commits only on a tag push, in the one step that gets the SVN secrets', () => {
		const withSecrets = steps.filter( ( step ) => JSON.stringify( step ).includes( 'secrets.' ) );
		expect( withSecrets.map( ( step ) => step.name ) ).toEqual( [ 'Commit to WordPress.org' ] );
		const [ commit ] = withSecrets;
		expect( commit.if ).toBe( "github.event_name == 'push' && startsWith(github.ref, 'refs/tags/')" );
		expect( commit.env ).toMatchObject( { SVN_USERNAME: '${{ secrets.SVN_USERNAME }}', SVN_PASSWORD: '${{ secrets.SVN_PASSWORD }}' } );
		expect( commit.run ).not.toMatch( /\$\{\{|SVN_PASSWORD|SVN_USERNAME|set -x/ );
		expect( steps.filter( ( step ) => step.run?.includes( 'wporg-svn.sh commit' ) ) ).toEqual( [ commit ] );
		expect( source.match( /secrets\./g ) ).toHaveLength( 2 );
	} );

	test( 'runs a tag push, and only a tag push, in the wordpress-org environment', () => {
		expect( jobs ).toHaveLength( 1 );
		expect( jobs[ 0 ].environment ).toBe( "${{ github.event_name == 'push' && 'wordpress-org' || '' }}" );
	} );

	test( 'checks the tagged commit is on main before touching SVN', () => {
		const names = steps.map( ( step ) => step.name );
		const onMain = steps.find( ( step ) => step.run?.includes( 'scripts/require-on-main.sh' ) );
		expect( onMain ).toMatchObject( { if: "github.event_name == 'push'", run: 'bash scripts/require-on-main.sh "$GITHUB_SHA" origin/main' } );
		const svnSteps = steps.filter( ( step ) => /\bsvn(admin)?\b|wporg-svn\.sh/.test( step.run ?? '' ) );
		expect( svnSteps.length ).toBeGreaterThan( 0 );
		for ( const step of svnSteps ) {
			expect( names.indexOf( step.name ), step.name ).toBeGreaterThan( names.indexOf( onMain!.name ) );
		}
	} );

	test( 'never lets a dry run replace a waiting release, nor cancels one', () => {
		expect( workflow.concurrency ).toEqual( { group: 'deploy-wordpress-org-${{ github.event_name }}', 'cancel-in-progress': false } );
	} );

	test( 'deploys the zip built by the build script', () => {
		const runs = steps.map( ( step ) => step.run ?? '' );
		const build = runs.findIndex( ( script ) => script.trim() === 'npm run zip' );
		const prepare = runs.findIndex( ( script ) => script.includes( 'scripts/wporg-svn.sh prepare build/hotspot-field-for-acf.zip ' ) );
		expect( build ).toBeGreaterThanOrEqual( 0 );
		expect( prepare ).toBeGreaterThan( build );
		expect( runs.join( '\n' ) ).not.toMatch( /rsync|\bzip -|svn (add|commit|import)/ );
	} );

	test( 'reads only the repository, and pins third-party actions to commit SHAs', () => {
		expect( workflow.permissions ).toEqual( { contents: 'read' } );
		for ( const step of steps.filter( ( item ) => item.uses ) ) {
			expect( step.uses ).toMatch( /^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/ );
		}
		expect( steps.find( ( step ) => step.uses?.startsWith( 'actions/checkout@' ) )?.with ).toEqual( { 'fetch-depth': 0, 'persist-credentials': false } );
	} );
} );
