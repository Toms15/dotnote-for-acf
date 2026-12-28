#!/usr/bin/env node
/**
 * Downloads ACF Pro into `.wp-env-plugins/advanced-custom-fields-pro`, where
 * `.wp-env.json` expects it.
 *
 * The version comes from DOTNOTE_ACF_PRO_VERSION: `pinned` (the default, the
 * version in package.json's config.acfProVersion), `minimum`, `latest` or an
 * exact version (see scripts/acf-pro-version.mjs). An installed ACF Pro of the
 * wanted version is kept; any other is replaced. The installed version is
 * always logged.
 *
 * The licence key is read from the ACF_PRO_LICENSE environment variable or,
 * failing that, from the git-ignored `.env` file at the repository root. The
 * key is never printed: errors only report the HTTP status.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { defaultPluginsDir, installedVersion, planInstall, resolveVersion, root } from './acf-pro-version.mjs';

const dirArg = process.argv.find( ( arg ) => arg.startsWith( '--plugins-dir=' ) );
const pluginsDir = dirArg ? resolve( dirArg.slice( '--plugins-dir='.length ) ) : defaultPluginsDir;
const target = join( pluginsDir, 'advanced-custom-fields-pro' );
const force = process.argv.includes( '--force' );

let wanted;
try {
	wanted = resolveVersion( process.env.DOTNOTE_ACF_PRO_VERSION );
} catch ( error ) {
	console.error( error.message );
	process.exit( 1 );
}

const plan = planInstall( installedVersion( pluginsDir ), wanted, force );
console.log( plan.message );
if ( ! plan.install ) {
	process.exit( 0 );
}

function readLicence() {
	if ( process.env.ACF_PRO_LICENSE ) {
		return process.env.ACF_PRO_LICENSE.trim();
	}
	const envFile = join( root, '.env' );
	if ( ! existsSync( envFile ) ) {
		return '';
	}
	for ( const line of readFileSync( envFile, 'utf8' ).split( /\r?\n/ ) ) {
		const match = line.match( /^\s*(?:export\s+)?ACF_PRO_LICENSE\s*=\s*(.*?)\s*$/ );
		if ( match ) {
			return match[ 1 ].replace( /^(['"])(.*)\1$/, '$2' ).trim();
		}
	}
	return '';
}

const licence = readLicence();
if ( ! licence ) {
	console.error(
		'ACF_PRO_LICENSE is not set. Add it to the git-ignored .env file (ACF_PRO_LICENSE=...) or export it.'
	);
	process.exit( 1 );
}

const url = new URL( 'https://connect.advancedcustomfields.com/v2/plugins/download' );
url.searchParams.set( 'p', 'pro' );
url.searchParams.set( 'k', licence );
if ( wanted !== 'latest' ) {
	url.searchParams.set( 't', wanted );
}

// The URL carries the licence key, so errors from fetch() are never shown:
// only a generic message and, when there is one, the HTTP status.
let zip;
try {
	const response = await fetch( url );
	if ( ! response.ok ) {
		console.error( `Downloading ACF Pro ${ wanted } failed with HTTP ${ response.status }. Check the licence key and that the version exists.` );
		process.exit( 1 );
	}
	zip = Buffer.from( await response.arrayBuffer() );
} catch {
	console.error( 'Downloading ACF Pro failed (network error).' );
	process.exit( 1 );
}

if ( zip.subarray( 0, 2 ).toString() !== 'PK' ) {
	console.error( 'Downloading ACF Pro did not return a zip file. Check the licence key.' );
	process.exit( 1 );
}

// Empty the plugin directory rather than removing it: a running wp-env
// bind-mounts that directory, and keeps seeing it only while it is the same one.
mkdirSync( target, { recursive: true } );
for ( const entry of readdirSync( target ) ) {
	rmSync( join( target, entry ), { recursive: true, force: true } );
}
const zipPath = join( pluginsDir, 'advanced-custom-fields-pro.zip' );
writeFileSync( zipPath, zip );
execFileSync( 'unzip', [ '-q', '-o', zipPath, '-d', pluginsDir ] );
rmSync( zipPath );

if ( ! existsSync( join( target, 'acf.php' ) ) ) {
	console.error( 'The ACF Pro archive did not contain advanced-custom-fields-pro/acf.php.' );
	process.exit( 1 );
}

const version = installedVersion( pluginsDir );
if ( wanted !== 'latest' && version !== wanted ) {
	console.error( `Asked for ACF Pro ${ wanted }, but the download is ACF Pro ${ version }.` );
	process.exit( 1 );
}
console.log( `ACF Pro ${ version } installed.` );
