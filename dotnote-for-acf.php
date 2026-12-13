<?php
/**
 * Plugin Name:       Dotnote for ACF
 * Description:       Add interactive hotspots to any image with ACF: editors place points on the image, visitors click each one to read its label and description.
 * Version:           1.0.1
 * Requires at least: 6.8
 * Requires PHP:      8.3
 * Author:            Tommaso Costantini
 * Author URI:        https://github.com/Toms15
 * License:           GPLv2 or later
 * License URI:       https://www.gnu.org/licenses/gpl-2.0.html
 * Text Domain:       dotnote-for-acf
 *
 * @package Dotnote
 */

namespace Dotnote;

defined( 'ABSPATH' ) || exit;

const VERSION             = '1.0.1';
const MINIMUM_ACF_VERSION = '6.6';
const PLUGIN_FILE         = __FILE__;

require_once __DIR__ . '/includes/class-linked-post.php';
require_once __DIR__ . '/includes/class-hotspot-value.php';
require_once __DIR__ . '/includes/class-field-resolver.php';
require_once __DIR__ . '/includes/class-renderer.php';
require_once __DIR__ . '/includes/class-shortcode.php';
require_once __DIR__ . '/includes/class-plugin.php';
require_once __DIR__ . '/includes/functions.php';

Plugin::boot();
