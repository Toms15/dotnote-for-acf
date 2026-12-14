<?php
/**
 * Run only by tests/e2e/phpunit-uploads.spec.ts.
 *
 * @package Dotnote
 */

/**
 * A test that uploads an image and fails.
 */
class FailingUploadTest extends Hotspot_Field_Test_Case {

	/**
	 * Fails after the upload.
	 */
	public function test_fails_after_an_upload(): void {
		$file = get_attached_file( $this->create_image() );

		$this->assertFileExists( $file );
		$this->assertNotEmpty( glob( preg_replace( '/\.jpg$/', '-*x*.jpg', $file ) ), 'WordPress generated sizes.' );
		$this->fail( 'Failed on purpose after the upload.' );
	}
}
