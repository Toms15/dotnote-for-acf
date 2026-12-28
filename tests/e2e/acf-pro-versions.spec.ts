import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse } from 'yaml';
import { expect, test } from './helpers';

/**
 * Which ACF Pro versions the development environment and CI install
 * (scripts/acf-pro-version.mjs, scripts/install-acf-pro.mjs), and the
 * scheduled run on the latest ACF Pro (.github/workflows/acf-pro-latest.yml,
 * scripts/report-acf-pro-latest.sh). These check files and scripts, not a
 * browser, and never download ACF Pro.
 */
const root = join( __dirname, '..', '..' );
const versionScript = join( root, 'scripts/acf-pro-version.mjs' );
const pinned = JSON.parse( readFileSync( join( root, 'package.json' ), 'utf8' ) ).config.acfProVersion as string;
const declaredMinimum = readFileSync( join( root, 'dotnote-for-acf.php' ), 'utf8' ).match( /const MINIMUM_ACF_VERSION\s*=\s*'([^']+)'/ )![ 1 ];

type Step = { name?: string; run?: string; uses?: string; with?: Record< string, string >; env?: Record< string, string > };
type Job = { name?: string; outputs?: Record< string, string >; needs?: string | string[]; if?: string; uses?: string; with?: Record< string, string >; secrets?: string | Record< string, string >; permissions?: Record< string, string >; env?: Record< string, string >; steps?: Step[] };
type Workflow = { on: Record< string, unknown >; env?: Record< string, string >; permissions?: Record< string, string >; jobs: Record< string, Job > };
const ci = parse( readFileSync( join( root, '.github/workflows/ci.yml' ), 'utf8' ) ) as Workflow;
const latest = parse( readFileSync( join( root, '.github/workflows/acf-pro-latest.yml' ), 'utf8' ) ) as Workflow;

/**
 * Runs a command and returns its exit status and output, without throwing.
 *
 * @param command Program.
 * @param args    Arguments.
 * @param env     Extra environment variables.
 */
function run( command: string, args: string[], env: Record< string, string > = {} ) {
	const { GITHUB_ACTIONS: _, ACF_PRO_LICENSE: __, DOTNOTE_ACF_PRO_VERSION: ___, ...base } = process.env;
	const result = spawnSync( command, args, { cwd: root, encoding: 'utf8', env: { ...base, ...env } } );
	return { status: result.status, stdout: result.stdout.trim(), output: `${ result.stdout }${ result.stderr }` };
}

/**
 * Writes a plugins directory holding an ACF Pro of the given version.
 *
 * @param version Version in acf.php's header.
 */
function fakeAcfPro( version: string ): string {
	const dir = mkdtempSync( join( tmpdir(), 'dotnote-acf-' ) );
	mkdirSync( join( dir, 'advanced-custom-fields-pro' ) );
	writeFileSync( join( dir, 'advanced-custom-fields-pro', 'acf.php' ), `<?php\n/*\nPlugin Name: Advanced Custom Fields PRO\nVersion: ${ version }\n*/\n` );
	return dir;
}

test.describe( 'ACF Pro versions', () => {
	test( 'one exact ACF Pro version is pinned, in package.json', () => {
		expect( pinned ).toMatch( /^\d+\.\d+\.\d+(\.\d+)?$/ );
		expect( run( 'node', [ versionScript ] ).stdout ).toBe( pinned );
		expect( run( 'node', [ versionScript, 'pinned' ] ).stdout ).toBe( pinned );
	} );

	test( 'local wp-env installs the pinned version by default', () => {
		const scripts = JSON.parse( readFileSync( join( root, 'package.json' ), 'utf8' ) ).scripts;
		expect( scripts[ 'env:start' ] ).toBe( 'npm run env:acf-pro && wp-env start' );
		expect( scripts[ 'env:acf-pro' ] ).toBe( 'node scripts/install-acf-pro.mjs' );

		const dir = fakeAcfPro( pinned );
		try {
			const result = run( 'node', [ 'scripts/install-acf-pro.mjs', `--plugins-dir=${ dir }` ] );
			expect( result.status ).toBe( 0 );
			expect( result.output ).toContain( `ACF Pro ${ pinned } is already installed` );
		} finally {
			rmSync( dir, { recursive: true, force: true } );
		}
	} );

	test( 'the installer replaces an installed ACF Pro that differs from the wanted version', async () => {
		const { planInstall } = await import( '../../scripts/acf-pro-version.mjs' );

		expect( planInstall( '6.8.12', '6.8.13' ) ).toEqual( { install: true, message: 'ACF Pro 6.8.12 is installed; replacing it with ACF Pro 6.8.13.' } );
		expect( planInstall( '6.8.13', '6.8.13' ) ).toEqual( { install: false, message: 'ACF Pro 6.8.13 is already installed (use --force to reinstall).' } );
		expect( planInstall( '6.8.13', '6.8.13', true ).install ).toBe( true );
		expect( planInstall( '', '6.6.0' ) ).toEqual( { install: true, message: 'Installing ACF Pro 6.6.0.' } );
		expect( planInstall( '6.8.13', 'latest' ).install ).toBe( true );
	} );

	test( 'the minimum version comes from the plugin\'s MINIMUM_ACF_VERSION', () => {
		const expected = declaredMinimum.split( '.' ).length === 2 ? `${ declaredMinimum }.0` : declaredMinimum;
		expect( run( 'node', [ versionScript, 'minimum' ] ).stdout ).toBe( expected );
	} );

	test( 'an exact version has three numbers, or four for an ACF hotfix release', () => {
		for ( const request of [ '6.8.13', '6.8.13.1' ] ) {
			const result = run( 'node', [ versionScript, request ] );
			expect( result.status, request ).toBe( 0 );
			expect( result.stdout, request ).toBe( request );

			const dir = fakeAcfPro( request );
			try {
				const install = run( 'node', [ 'scripts/install-acf-pro.mjs', `--plugins-dir=${ dir }` ], { DOTNOTE_ACF_PRO_VERSION: request } );
				expect( install.status, request ).toBe( 0 );
				expect( install.output, request ).toContain( `ACF Pro ${ request } is already installed` );
			} finally {
				rmSync( dir, { recursive: true, force: true } );
			}
		}
	} );

	test( 'unknown version requests fail', () => {
		for ( const request of [ 'bogus', '6.6', '6.8.13.', '6.8.13.1.1', '6.8.13-beta1' ] ) {
			const result = run( 'node', [ versionScript, request ] );
			expect( result.status, request ).toBe( 1 );
			expect( result.output, request ).toContain( 'use pinned, minimum, latest or an exact version (x.y.z or x.y.z.w)' );
		}
	} );
} );

test.describe( 'CI on ACF Pro versions', () => {
	test( 'pull requests and main install the pinned version unless a caller passes one', () => {
		expect( Object.keys( ci.on ) ).toEqual( [ 'pull_request', 'push', 'workflow_call' ] );
		expect( Object.keys( ( ci.on.workflow_call as { secrets: Record< string, unknown > } ).secrets ) ).toEqual( [ 'ACF_PRO_LICENSE' ] );
		expect( ci.env ).toEqual( { DOTNOTE_ACF_PRO_VERSION: "${{ inputs.acf-pro || 'pinned' }}" } );
		for ( const name of [ 'phpunit', 'e2e', 'e2e-oldest-wordpress' ] ) {
			expect( ci.jobs[ name ].env?.DOTNOTE_ACF_PRO_VERSION, name ).toBeUndefined();
		}
	} );

	test( 'a job runs PHPUnit and the ACF block tests on the minimum ACF Pro', () => {
		const job = ci.jobs[ 'acf-pro-minimum' ];
		expect( job.needs ).toBe( 'acf-pro' );
		expect( job.env ).toEqual( { DOTNOTE_ACF_PRO_VERSION: 'minimum' } );
		expect( job.if ).toBe( '${{ !inputs.acf-pro }}' );
		const runs = job.steps!.map( ( step ) => step.run ?? '' );
		expect( runs.some( ( script ) => script.includes( 'npm run env:start' ) ) ).toBe( true );
		expect( runs.some( ( script ) => script.includes( 'node scripts/acf-pro-version.mjs installed' ) && script.includes( '[ "$installed" = "$minimum" ]' ) ) ).toBe( true );
		expect( runs ).toContain( 'npm run test:php:default' );
		expect( runs ).toContain( 'npx playwright test tests/e2e/acf-block.spec.ts' );
	} );

	test( 'a daily workflow on main runs CI on the latest ACF Pro', () => {
		expect( latest.on ).toEqual( { schedule: [ { cron: '23 5 * * *' } ], workflow_dispatch: null } );
		expect( latest.permissions ).toEqual( { contents: 'read' } );

		const resolve = latest.jobs.resolve;
		const download = resolve.steps!.find( ( step ) => step.run === 'node scripts/install-acf-pro.mjs' );
		expect( download?.env ).toEqual( { ACF_PRO_LICENSE: '${{ secrets.ACF_PRO_LICENSE }}', DOTNOTE_ACF_PRO_VERSION: 'latest' } );
		expect( resolve.outputs ).toEqual( { version: '${{ steps.version.outputs.version }}' } );

		expect( latest.jobs.ci ).toMatchObject( {
			needs: 'resolve',
			uses: './.github/workflows/ci.yml',
			with: { 'acf-pro': '${{ needs.resolve.outputs.version }}' },
			secrets: { ACF_PRO_LICENSE: '${{ secrets.ACF_PRO_LICENSE }}' },
		} );
	} );

	test( 'a failed scheduled run reports to an issue, with the only write permission', () => {
		const report = latest.jobs.report;
		expect( report.needs ).toEqual( [ 'resolve', 'ci' ] );
		expect( report.if ).toBe( "${{ failure() && github.ref == 'refs/heads/main' }}" );
		expect( report.permissions ).toEqual( { contents: 'read', issues: 'write' } );
		const step = report.steps!.find( ( item ) => item.run?.includes( 'scripts/report-acf-pro-latest.sh' ) );
		expect( step?.env?.ACF_PRO_VERSION ).toBe( '${{ needs.resolve.outputs.version }}' );
		expect( JSON.stringify( report ) ).not.toContain( 'secrets.' );
		for ( const [ name, job ] of Object.entries( latest.jobs ) ) {
			if ( name !== 'report' ) {
				expect( job.permissions, name ).toBeUndefined();
			}
		}
	} );
} );

test.describe( 'Report of the latest ACF Pro run', () => {
	let bin: string;
	let log: string;

	test.beforeEach( () => {
		bin = mkdtempSync( join( tmpdir(), 'dotnote-gh-' ) );
		log = join( bin, 'calls.log' );
		// A stand-in for gh: logs each call; `issue list` prints GH_FAKE_ISSUE.
		writeFileSync(
			join( bin, 'gh' ),
			`#!/usr/bin/env bash\nprintf '%s\\n' "$*" >> "${ log }"\nif [ "$1 $2" = "issue list" ]; then printf '%s' "\${GH_FAKE_ISSUE:-}"; fi\n`
		);
		chmodSync( join( bin, 'gh' ), 0o755 );
	} );

	test.afterEach( () => {
		rmSync( bin, { recursive: true, force: true } );
	} );

	/**
	 * Runs the report script with the fake gh first on PATH.
	 *
	 * @param version  ACF Pro version argument.
	 * @param openIssue Number of the open issue gh finds ('' for none).
	 */
	function report( version: string, openIssue = '' ) {
		const result = run( 'bash', [ 'scripts/report-acf-pro-latest.sh', version, 'https://github.example/run/1' ], { PATH: `${ bin }:${ process.env.PATH }`, GH_FAKE_ISSUE: openIssue } );
		return { ...result, calls: readFileSync( log, 'utf8' ) };
	}

	test( 'opens an issue naming the ACF Pro version when none is open', () => {
		const result = report( '6.9.0' );
		expect( result.status ).toBe( 0 );
		expect( result.calls ).toContain( 'issue list --state open --search "Scheduled CI fails on the latest ACF Pro" in:title' );
		expect( result.calls ).toContain( 'issue create --title Scheduled CI fails on the latest ACF Pro (6.9.0) --body The scheduled run of the suites on ACF Pro 6.9.0 failed: https://github.example/run/1' );
		expect( result.calls ).not.toContain( 'issue comment' );
	} );

	test( 'updates the open issue instead of opening another', () => {
		const result = report( '6.9.1', '52' );
		expect( result.status ).toBe( 0 );
		expect( result.calls ).toContain( 'issue edit 52 --title Scheduled CI fails on the latest ACF Pro (6.9.1)' );
		expect( result.calls ).toContain( 'issue comment 52 --body The scheduled run of the suites on ACF Pro 6.9.1 failed: https://github.example/run/1' );
		expect( result.calls ).not.toContain( 'issue create' );
	} );

	test( 'says so when the latest version could not be found', () => {
		const result = report( '' );
		expect( result.status ).toBe( 0 );
		expect( result.calls ).toContain( 'issue create --title Scheduled CI fails on the latest ACF Pro --body The scheduled run of the suites on the latest ACF Pro (its version could not be found) failed' );
	} );
} );
