<?php
/**
 * Run only by tests/e2e/phpunit-uploads.spec.ts.
 *
 * @package Dotnote
 */

/**
 * A test that passes but leaves a file in the uploads folder.
 */
class StrayUploadTest extends WP_UnitTestCase {

	/**
	 * Uploads a file and does not delete it.
	 */
	public function test_leaves_a_file_behind(): void {
		$upload = wp_upload_bits( 'dotnote-stray-upload.txt', null, 'Left behind on purpose.' );

		$this->assertFileExists( $upload['file'] );
	}
}
