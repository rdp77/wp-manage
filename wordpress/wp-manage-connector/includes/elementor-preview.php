<?php
/**
 * Corrects Elementor's public preview links for the dashboard, which adds wpmc_preview to them.
 *
 * Elementor 4.4 has three problems with them:
 * - A link shows the revision with the highest id, which can be an undo point instead of the
 *   newest state.
 * - It uses the style sheet of the live page.
 * - It stores what it renders in the caches of the live page, so visitors could see changes
 *   that are not published.
 */

defined( 'ABSPATH' ) || exit;

// Elementor has checked the signature and the age of the link by then.
add_action( 'elementor/mcp/preview/activated', 'wpmc_correct_preview' );

function wpmc_correct_preview( $post ) {
	// phpcs:ignore WordPress.Security.NonceVerification.Recommended
	if ( ! isset( $_GET['wpmc_preview'] ) ) {
		return;
	}
	wpmc_keep_preview_in_memory( $post->ID, wpmc_newest_elementor_state( $post ) );
	// Styles in the page itself instead of in a file that the live page uses too.
	add_filter(
		'pre_option_elementor_css_print_method',
		static function () {
			return 'internal';
		}
	);
	wpmc_use_preview_styles( $post->ID );
}

/** Changes to a live page wait in an autosave until they are published. */
function wpmc_newest_elementor_state( $post ) {
	$autosave = wp_get_post_autosave( $post->ID );
	$is_newer = $autosave && $autosave->post_modified_gmt > $post->post_modified_gmt;
	$source   = $is_newer ? $autosave->ID : $post->ID;
	return array(
		'_elementor_data'          => array( get_metadata( 'post', $source, '_elementor_data', true ) ),
		'_elementor_page_settings' => array( get_metadata( 'post', $source, '_elementor_page_settings', true ) ),
		// Empty, so that both are made again from this state.
		'_elementor_css'           => array( '' ),
		'_elementor_element_cache' => array( '' ),
	);
}

/** Lets this request read the given meta of a post, and keeps its writes out of the database. */
function wpmc_keep_preview_in_memory( $post_id, $meta ) {
	add_filter(
		'get_post_metadata',
		static function ( $value, $object_id, $key ) use ( $post_id, &$meta ) {
			return (int) $object_id === $post_id && isset( $meta[ $key ] ) ? $meta[ $key ] : $value;
		},
		// After Elementor, which answers with the revision of the link.
		20,
		3
	);
	add_filter(
		'update_post_metadata',
		static function ( $check, $object_id, $key, $value ) use ( $post_id, &$meta ) {
			if ( (int) $object_id !== $post_id ) {
				return $check;
			}
			$meta[ $key ] = array( $value );
			return true;
		},
		20,
		4
	);
	add_filter(
		'delete_post_metadata',
		static function ( $check, $object_id, $key ) use ( $post_id, &$meta ) {
			if ( (int) $object_id !== $post_id ) {
				return $check;
			}
			$meta[ $key ] = array( '' );
			return true;
		},
		20,
		3
	);
}

function wpmc_use_preview_styles( $post_id ) {
	// Undoing a change does not renew these styles, so make them again for every preview.
	do_action( 'elementor/atomic-widgets/styles/clear', array( 'local', $post_id, 'preview' ) );

	$is_preview = false;
	// Only while Elementor chooses its style sheets: the rest must render like the live page.
	add_action(
		'elementor/atomic-widgets/styles/register',
		static function () use ( &$is_preview ) {
			global $wp_query;
			$is_preview           = $wp_query->is_preview;
			$wp_query->is_preview = true;
		},
		0
	);
	add_action(
		'elementor/atomic-widgets/styles/register',
		static function () use ( &$is_preview ) {
			global $wp_query;
			$wp_query->is_preview = $is_preview;
		},
		PHP_INT_MAX
	);
}
