import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { expect, test } from './helpers';

/**
 * The CI workflow's policy for runs without the ACF Pro licence (pull
 * requests from forks or Dependabot): the run fails, so no green check stands
 * for a run that tested nothing. These check the workflow file, not a browser.
 */
const root = join( __dirname, '..', '..' );
const source = readFileSync( join( root, '.github/workflows/ci.yml' ), 'utf8' );
type Step = { name?: string; run?: string; env?: Record< string, string > };
type Job = { needs?: string | string[]; if?: string; env?: Record< string, string >; steps?: Step[] };
const workflow = parse( source ) as { env?: Record< string, string >; jobs: Record< string, Job > };
const jobs = workflow.jobs;
const licenceStep = jobs[ 'acf-pro' ].steps!.find( ( step ) => step.env?.ACF_PRO_LICENSE );

/**
 * Runs the licence check step's script with a given secret value.
 *
 * @param licence Value of ACF_PRO_LICENSE ('' when the secret is unavailable).
 */
function checkLicence( licence: string ) {
	const { GITHUB_ACTIONS: _, ACF_PRO_LICENSE: __, ...base } = process.env;
	const result = spawnSync( 'bash', [ '--noprofile', '--norc', '-eo', 'pipefail', '-c', licenceStep!.run! ], { encoding: 'utf8', env: { ...base, ACF_PRO_LICENSE: licence } } );
	return { status: result.status, output: `${ result.stdout }${ result.stderr }` };
}

test.describe( 'CI workflow', () => {
	test( 'fails, telling a maintainer what to do, when the ACF Pro licence is unavailable', () => {
		expect( licenceStep?.env ).toEqual( { ACF_PRO_LICENSE: '${{ secrets.ACF_PRO_LICENSE }}' } );
		const result = checkLicence( '' );
		expect( result.status ).toBe( 1 );
		expect( result.output ).toContain( '::error title=ACF Pro licence unavailable::' );
		expect( result.output ).toContain( 'A maintainer must push the changes to a branch of this repository and run CI from there.' );
	} );

	test( 'passes the licence check without printing the licence', () => {
		const result = checkLicence( 'not-a-real-licence-key' );
		expect( result.status ).toBe( 0 );
		expect( result.output ).not.toContain( 'not-a-real-licence-key' );
	} );

	test( 'never skips the jobs that need ACF Pro on a green run', () => {
		for ( const name of [ 'phpunit', 'e2e', 'e2e-oldest-wordpress' ] ) {
			expect( jobs[ name ].needs, name ).toBe( 'acf-pro' );
			expect( jobs[ name ].if, name ).toBeUndefined();
		}
		expect( source ).not.toContain( '::warning title=ACF Pro licence' );
	} );

	test( 'passes the licence only to the steps that check it or download ACF Pro', () => {
		const latest = parse( readFileSync( join( root, '.github/workflows/acf-pro-latest.yml' ), 'utf8' ) ) as typeof workflow;
		for ( const [ file, flow ] of Object.entries( { 'ci.yml': workflow, 'acf-pro-latest.yml': latest } ) ) {
			expect( JSON.stringify( flow.env ?? {} ), file ).not.toContain( 'secrets.' );
			for ( const [ name, job ] of Object.entries( flow.jobs ) ) {
				expect( JSON.stringify( job.env ?? {} ), `${ file } ${ name }` ).not.toContain( 'secrets.' );
				for ( const step of job.steps ?? [] ) {
					if ( JSON.stringify( step ).includes( 'secrets.' ) ) {
						expect( step === licenceStep || /npm run env:start|node scripts\/install-acf-pro\.mjs/.test( step.run ?? '' ), `${ file } ${ name }: ${ step.name }` ).toBe( true );
					}
				}
			}
		}
	} );
} );
