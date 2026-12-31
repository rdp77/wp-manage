<?php
/**
 * Plugin Name: WP Manage Connector
 * Description: Lets a WP Manage dashboard check and run WordPress, plugin and theme updates, read Search Console (Site Kit), Rank Math and All-In-One Security data, control Turnau, Shortsmith and Advanced Database Cleaner, and exposes basic content tools over MCP.
 * Version: 1.14.0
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

function wpmc_can_manage_options() {
	return current_user_can( 'manage_options' );
}

/** A route for administrators. */
function wpmc_add_route( $method, $path, $callback, array $args = array() ) {
	register_rest_route(
		WPMC_NAMESPACE,
		$path,
		array(
			'methods'             => $method,
			'callback'            => $callback,
			'permission_callback' => 'wpmc_can_manage_options',
			'args'                => $args,
		)
	);
}

/** What the dashboard shows of an article. Null when the post is gone. */
function wpmc_article( $post_id ) {
	$post = get_post( $post_id );
	return $post ? array(
		'id'      => $post->ID,
		'title'   => wpmc_plain_text( get_the_title( $post ) ),
		'status'  => $post->post_status,
		'url'     => get_permalink( $post ),
		'editUrl' => get_edit_post_link( $post, 'raw' ),
	) : null;
}

require __DIR__ . '/includes/updates.php';
require __DIR__ . '/includes/themes.php';
require __DIR__ . '/includes/packages.php';
require_once __DIR__ . '/includes/recovery.php';
require __DIR__ . '/includes/rollback.php';
require __DIR__ . '/includes/backup.php';
require __DIR__ . '/includes/restore.php';
require __DIR__ . '/includes/search-console.php';
require __DIR__ . '/includes/index-status.php';
require __DIR__ . '/includes/page-speed.php';
require __DIR__ . '/includes/seo.php';
require __DIR__ . '/includes/seo-posts.php';
require __DIR__ . '/includes/merge.php';
require __DIR__ . '/includes/tag-archives.php';
require __DIR__ . '/includes/security.php';
require __DIR__ . '/includes/turnau.php';
require __DIR__ . '/includes/turnau-manage.php';
require __DIR__ . '/includes/turnau-ideas.php';
require __DIR__ . '/includes/turnau-calendar.php';
require __DIR__ . '/includes/turnau-refresh.php';
require __DIR__ . '/includes/shortsmith.php';
require __DIR__ . '/includes/shortsmith-videos.php';
require __DIR__ . '/includes/database-cleaner.php';
require __DIR__ . '/includes/content.php';
require __DIR__ . '/includes/elementor-preview.php';
