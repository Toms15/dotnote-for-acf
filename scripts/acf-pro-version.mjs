#!/usr/bin/env node
/**
 * Which ACF Pro version the development environment and CI install.
 *
 * A version request is one of:
 * - `pinned` (the default): the version pinned in package.json
 *   (`config.acfProVersion`), used by local wp-env and by pull request and
 *   `main` CI;
 * - `minimum`: the oldest version the plugin supports, from the plugin's
 *   `MINIMUM_ACF_VERSION` constant (`6.6` means 6.6.0);
 * - `latest`: whatever ACF currently releases;
 * - an exact version: `x.y.z`, or `x.y.z.w` for an ACF hotfix release
 *   (6.8.13.1).
 *
 * Run as a script, it prints the resolved version of a request
 * (`node scripts/acf-pro-version.mjs minimum`), or the installed one
 * (`node scripts/acf-pro-version.mjs installed`).
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = join( dirname( fileURLToPath( import.meta.url ) ), '..' );
export const defaultPluginsDir = join( root, '.wp-env-plugins' );

const exactVersion = /^\d+\.\d+\.\d+(?:\.\d+)?$/;

/**
 * The ACF Pro version pinned in package.json.
 *
 * @param {string} base Repository root.
 * @return {string} An exact version.
 */
export function pinnedVersion( base = root ) {
	const version = JSON.parse( readFileSync( join( base, 'package.json' ), 'utf8' ) ).config?.acfProVersion;
	if ( ! exactVersion.test( version ?? '' ) ) {
		throw new Error( 'package.json must pin ACF Pro as an exact version in config.acfProVersion (x.y.z or x.y.z.w).' );
	}
	return version;
}

/**
 * The oldest ACF Pro version the plugin supports, from its MINIMUM_ACF_VERSION
 * constant, as an exact version ACF can download.
 *
 * @param {string} base Repository root.
 * @return {string} An exact x.y.z version.
 */
export function minimumVersion( base = root ) {
	const source = readFileSync( join( base, 'dotnote-for-acf.php' ), 'utf8' );
	const match = source.match( /const\s+MINIMUM_ACF_VERSION\s*=\s*'(\d+\.\d+(?:\.\d+)?)'/ );
	if ( ! match ) {
		throw new Error( 'dotnote-for-acf.php declares no MINIMUM_ACF_VERSION.' );
	}
	return match[ 1 ].split( '.' ).length === 2 ? `${ match[ 1 ] }.0` : match[ 1 ];
}

/**
 * Resolves a version request.
 *
 * @param {string} request `pinned`, `minimum`, `latest` or an exact version (empty means pinned).
 * @param {string} base    Repository root.
 * @return {string} An exact version, or `latest`.
 */
export function resolveVersion( request, base = root ) {
	const value = ( request ?? '' ).trim() || 'pinned';
	if ( value === 'pinned' ) {
		return pinnedVersion( base );
	}
	if ( value === 'minimum' ) {
		return minimumVersion( base );
	}
	if ( value === 'latest' || exactVersion.test( value ) ) {
		return value;
	}
	throw new Error( `Unknown ACF Pro version "${ value }": use pinned, minimum, latest or an exact version (x.y.z or x.y.z.w).` );
}

/**
 * The version of the ACF Pro installed in a plugins directory.
 *
 * @param {string} pluginsDir Directory holding advanced-custom-fields-pro/.
 * @return {string} Its version, or '' when none is installed.
 */
export function installedVersion( pluginsDir = defaultPluginsDir ) {
	const file = join( pluginsDir, 'advanced-custom-fields-pro', 'acf.php' );
	if ( ! existsSync( file ) ) {
		return '';
	}
	return readFileSync( file, 'utf8' ).match( /Version:\s*(\S+)/ )?.[ 1 ] ?? 'unknown';
}

/**
 * Decides whether to download ACF Pro.
 *
 * @param {string}  installed Installed version ('' when none).
 * @param {string}  wanted    Resolved version (exact or `latest`).
 * @param {boolean} force     Reinstall even when the wanted version is there.
 * @return {{ install: boolean, message: string }} The decision and the line to log.
 */
export function planInstall( installed, wanted, force = false ) {
	const target = wanted === 'latest' ? 'the latest ACF Pro' : `ACF Pro ${ wanted }`;
	if ( ! installed ) {
		return { install: true, message: `Installing ${ target }.` };
	}
	if ( installed === wanted && ! force ) {
		return { install: false, message: `ACF Pro ${ installed } is already installed (use --force to reinstall).` };
	}
	if ( installed === wanted || wanted === 'latest' ) {
		return { install: true, message: `ACF Pro ${ installed } is installed; reinstalling ${ target }.` };
	}
	return { install: true, message: `ACF Pro ${ installed } is installed; replacing it with ${ target }.` };
}

if ( process.argv[ 1 ] && resolve( process.argv[ 1 ] ) === fileURLToPath( import.meta.url ) ) {
	const request = process.argv[ 2 ] ?? 'pinned';
	try {
		console.log( request === 'installed' ? installedVersion() : resolveVersion( request ) );
	} catch ( error ) {
		console.error( error.message );
		process.exit( 1 );
	}
}
