<?php
/**
 * PHPUnit bootstrap: loads the WordPress test suite with this plugin active.
 * Runs inside wp-env's tests-cli container.
 *
 * By default ACF Pro is loaded too. Two environment variables simulate the
 * requirement failures instead:
 * - DOTNOTE_TESTS_WITHOUT_ACF=1 does not load ACF at all;
 * - DOTNOTE_TESTS_REPORTED_ACF_VERSION=x.y.z makes the installed ACF report
 *   that version (its code stays the installed one's).
 *
 * @package Dotnote
 */

$dotnote_tests_dir = getenv( 'WP_TESTS_DIR' );

if ( ! $dotnote_tests_dir || ! file_exists( $dotnote_tests_dir . '/includes/functions.php' ) ) {
	fwrite( STDERR, "The WordPress test suite was not found. Run the tests with `npm run test:php`.\n" ); // phpcs:ignore WordPress.WP.AlternativeFunctions.file_system_operations_fwrite
	exit( 1 );
}

define( 'WP_TESTS_PHPUNIT_POLYFILLS_PATH', dirname( __DIR__, 2 ) . '/vendor/yoast/phpunit-polyfills' ); // phpcs:ignore WordPress.NamingConventions.PrefixAllGlobals.NonPrefixedConstantFound -- Read by the WordPress test suite.

require_once $dotnote_tests_dir . '/includes/functions.php';

tests_add_filter(
	'muplugins_loaded',
	static function (): void {
		if ( ! getenv( 'DOTNOTE_TESTS_WITHOUT_ACF' ) ) {
			require_once WP_PLUGIN_DIR . '/advanced-custom-fields-pro/acf.php';
			// ACF blocks holding a Hotspot Field, shared with the Playwright suite.
			require_once dirname( __DIR__ ) . '/fixtures/hotspot-test-blocks/hotspot-test-blocks.php';
		}

		$acf_version = getenv( 'DOTNOTE_TESTS_REPORTED_ACF_VERSION' );
		if ( $acf_version ) {
			add_filter( 'acf/settings/version', static fn () => $acf_version );
		}

		require_once dirname( __DIR__, 2 ) . '/dotnote-for-acf.php';
	}
);

require $dotnote_tests_dir . '/includes/bootstrap.php';

// ACF hooks its local meta (which lets get_field() read an ACF block's values
// while the block renders) into WordPress when first used. Using it now puts
// that hook among those the test suite restores after each test.
if ( function_exists( 'acf_get_instance' ) ) {
	acf_get_instance( 'ACF_Local_Meta' );
}

require_once __DIR__ . '/includes/class-hotspot-field-test-case.php';

/**
 * Lists the files in the uploads folder of the test site.
 *
 * @return list<string> Paths.
 */
function dotnote_tests_uploaded_files(): array {
	$folder = wp_upload_dir( null, false )['basedir'];

	if ( ! is_dir( $folder ) ) {
		return array();
	}

	$files = new RecursiveIteratorIterator( new RecursiveDirectoryIterator( $folder, FilesystemIterator::SKIP_DOTS ) );

	return array_keys( iterator_to_array( $files ) );
}

// Fails the run, whatever its tests' result, when the uploads folder holds
// files it did not hold before. It only reports them: a file that appeared
// meanwhile may not come from the tests.
$dotnote_tests_files_before = dotnote_tests_uploaded_files();

register_shutdown_function(
	static function () use ( $dotnote_tests_files_before ): void {
		$left_behind = array_diff( dotnote_tests_uploaded_files(), $dotnote_tests_files_before );

		if ( array() === $left_behind ) {
			return;
		}

		fwrite( // phpcs:ignore WordPress.WP.AlternativeFunctions.file_system_operations_fwrite
			STDERR,
			"\nThe tests left files in the uploads folder. Upload images with create_image(), which deletes them, or delete them in the test:\n- "
				. implode( "\n- ", $left_behind ) . "\n"
		);
		exit( 1 );
	}
);
