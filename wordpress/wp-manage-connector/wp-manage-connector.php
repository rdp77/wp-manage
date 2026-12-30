<?php
/**
 * Plugin Name: WP Manage Connector
 * Description: Lets a WP Manage dashboard check and run WordPress and plugin updates, read Search Console (Site Kit), Rank Math and All-In-One Security data, and exposes basic content tools over MCP.
 * Version: 1.2.0
 * Requires at least: 6.9
 * Requires PHP: 7.4
 * License: GPL-2.0-or-later
 */

defined( 'ABSPATH' ) || exit;

const WPMC_FILE      = __FILE__;
const WPMC_NAMESPACE = 'wp-manage/v1';

function wpmc_plain_text( $text ) {
	return trim( html_entity_decode( wp_strip_all_tags( (string) $text ), ENT_QUOTES | ENT_HTML5, 'UTF-8' ) );
}

require __DIR__ . '/includes/updates.php';
require __DIR__ . '/includes/search-console.php';
require __DIR__ . '/includes/seo.php';
require __DIR__ . '/includes/security.php';
require __DIR__ . '/includes/content.php';
