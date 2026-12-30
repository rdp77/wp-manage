<?php
/**
 * Decides whether Google may index the tag pages, through the settings of Rank Math.
 */

defined( 'ABSPATH' ) || exit;

add_action( 'rest_api_init', 'wpmc_register_tag_archives_routes' );

function wpmc_register_tag_archives_routes() {
	register_rest_route(
		WPMC_NAMESPACE,
		'/tag-archives',
		array(
			array(
				'methods'             => 'GET',
				'callback'            => 'wpmc_tag_archives',
				'permission_callback' => 'wpmc_can_manage_options',
			),
			array(
				'methods'             => 'POST',
				'callback'            => 'wpmc_set_tag_archives',
				'permission_callback' => 'wpmc_can_manage_options',
				'args'                => array(
					'indexed' => array(
						'type'     => 'boolean',
						'required' => true,
					),
				),
			),
		)
	);
}

function wpmc_tag_archives() {
	if ( ! class_exists( 'RankMath' ) ) {
		return new WP_Error( 'wpmc_no_rank_math', 'Rank Math is not active on this site.', array( 'status' => 409 ) );
	}
	$titles = (array) get_option( 'rank-math-options-titles', array() );
	$custom = isset( $titles['tax_post_tag_custom_robots'] ) && 'on' === $titles['tax_post_tag_custom_robots'];
	$robots = $custom && isset( $titles['tax_post_tag_robots'] ) ? $titles['tax_post_tag_robots'] : ( isset( $titles['robots_global'] ) ? $titles['robots_global'] : array() );
	return array(
		'total'   => (int) wp_count_terms(
			array(
				'taxonomy'   => 'post_tag',
				'hide_empty' => true,
			)
		),
		'indexed' => ! in_array( 'noindex', (array) $robots, true ),
	);
}

/** Also takes the tag pages out of the sitemap, which should list only pages meant for Google. */
function wpmc_set_tag_archives( WP_REST_Request $request ) {
	if ( ! class_exists( 'RankMath' ) ) {
		return new WP_Error( 'wpmc_no_rank_math', 'Rank Math is not active on this site.', array( 'status' => 409 ) );
	}
	try {
		$titles  = (array) get_option( 'rank-math-options-titles', array() );
		$sitemap = (array) get_option( 'rank-math-options-sitemap', array() );
		$robots  = isset( $titles['tax_post_tag_robots'] ) ? (array) $titles['tax_post_tag_robots'] : array();

		$titles['tax_post_tag_custom_robots'] = 'on';
		$titles['tax_post_tag_robots']        = array_values( array_diff( $robots, array( 'index', 'noindex' ) ) );
		if ( ! $request['indexed'] ) {
			$titles['tax_post_tag_robots'][] = 'noindex';
		}
		$sitemap['tax_post_tag_sitemap'] = $request['indexed'] ? 'on' : 'off';

		RankMath\Helper::update_all_settings( null, $titles, $sitemap );
		rank_math()->settings->reset();
		if ( class_exists( 'RankMath\Sitemap\Cache' ) ) {
			RankMath\Sitemap\Cache::invalidate_storage();
		}
		// Stored copies of the tag pages still hold the old setting.
		do_action( 'litespeed_purge_all' );
	} catch ( Throwable $error ) {
		// These are internals of Rank Math, so an update may change them.
		return new WP_Error( 'wpmc_rank_math_failed', 'Rank Math: ' . $error->getMessage(), array( 'status' => 500 ) );
	}
	return wpmc_tag_archives();
}
