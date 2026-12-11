<?php
/**
 * Tests for the notice shown when ACF reports a version older than 6.6.
 *
 * The suite runs on the installed ACF Pro, made to report 6.5.3
 * (DOTNOTE_TESTS_REPORTED_ACF_VERSION): it tests the plugin's version check
 * and notice, not real old ACF code. CI runs the default suite on the oldest
 * supported ACF Pro for that.
 *
 * @package Dotnote
 */

/**
 * With an ACF reporting an unsupported version, the plugin adds no field type
 * and shows a notice.
 */
class AcfVersionNoticeTest extends WP_UnitTestCase {

	/**
	 * The Hotspot field type is not offered.
	 */
	public function test_hotspot_field_type_is_not_registered(): void {
		$this->assertTrue( version_compare( acf_get_setting( 'version' ), '6.6', '<' ), 'This suite must run with ACF reporting a version below 6.6.' );

		$this->assertNull( acf_get_field_type( 'dotnote_hotspot' ) );
	}

	/**
	 * Administrators see a notice asking for ACF 6.6 or later.
	 */
	public function test_administrators_see_a_requirement_notice(): void {
		wp_set_current_user( self::factory()->user->create( array( 'role' => 'administrator' ) ) );

		$this->assertStringContainsString(
			'Dotnote for ACF requires Advanced Custom Fields (or ACF Pro) 6.6 or later.',
			get_echo( 'do_action', array( 'admin_notices' ) )
		);
	}
}
