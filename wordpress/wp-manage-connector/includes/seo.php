<?php
/**
 * Reads Rank Math.
 */

defined( 'ABSPATH' ) || exit;

add_action( 'rest_api_init', 'wpmc_register_seo_routes' );

function wpmc_register_seo_routes() {
	register_rest_route(
		WPMC_NAMESPACE,
		'/seo',
		array(
			'methods'             => 'GET',
			'callback'            => 'wpmc_seo',
			'permission_callback' => static function () {
				return current_user_can( 'manage_options' );
			},
			'args'                => array(
				'audit' => array(
					'type'        => 'boolean',
					'default'     => false,
					'description' => 'Run the Rank Math site audit again first.',
				),
			),
		)
	);
}

/** Summarises Rank Math: the scores of published content, and the last site audit. */
function wpmc_seo( WP_REST_Request $request ) {
	if ( ! class_exists( 'RankMath' ) ) {
		return new WP_Error( 'wpmc_no_rank_math', 'Rank Math is not active on this site.', array( 'status' => 409 ) );
	}
	global $wpdb;

	$types = array_values( array_diff( get_post_types( array( 'public' => true ) ), array( 'attachment' ) ) );
	$in    = implode( ',', array_fill( 0, count( $types ), '%s' ) );
	// The limits are those of Rank Math itself. Posts without a score were never opened in its editor.
	// phpcs:disable WordPress.DB
	$counts = $wpdb->get_row(
		$wpdb->prepare(
			"SELECT COUNT(*) AS total,
				COALESCE( SUM( s.score > 80 ), 0 ) AS good,
				COALESCE( SUM( s.score BETWEEN 51 AND 80 ), 0 ) AS fair,
				COALESCE( SUM( s.score <= 50 ), 0 ) AS bad,
				COALESCE( SUM( s.score IS NULL ), 0 ) AS unscored
			FROM {$wpdb->posts} p
			LEFT JOIN (
				SELECT post_id, MAX( CAST( meta_value AS UNSIGNED ) ) AS score
				FROM {$wpdb->postmeta}
				WHERE meta_key = 'rank_math_seo_score' AND meta_value <> ''
				GROUP BY post_id
			) s ON s.post_id = p.ID
			WHERE p.post_status = 'publish' AND p.post_type IN ( $in )",
			$types
		),
		ARRAY_A
	);
	// phpcs:enable

	$worst = get_posts(
		array(
			'post_type'      => $types,
			'post_status'    => 'publish',
			'posts_per_page' => 5,
			'orderby'        => 'meta_value_num',
			'order'          => 'ASC',
			'meta_query'     => array(
				array(
					'key'     => 'rank_math_seo_score',
					'value'   => array( 0, 80 ),
					'compare' => 'BETWEEN',
					'type'    => 'NUMERIC',
				),
			),
			'meta_key'       => 'rank_math_seo_score',
		)
	);

	return array(
		'version' => defined( 'RANK_MATH_VERSION' ) ? RANK_MATH_VERSION : rank_math()->version,
		'posts'   => array_map( 'intval', $counts ),
		'worst'   => array_map(
			static function ( $post ) {
				return array(
					'id'      => $post->ID,
					'title'   => wpmc_plain_text( get_the_title( $post ) ),
					'url'     => get_permalink( $post ),
					'editUrl' => get_edit_post_link( $post, 'raw' ),
					'score'   => (int) get_post_meta( $post->ID, 'rank_math_seo_score', true ),
				);
			},
			$worst
		),
		'audit'   => wpmc_seo_audit( $request['audit'] ),
	);
}

/** The site audit of Rank Math, or null if it never ran. A new audit sends the site address to rankmath.com. */
function wpmc_seo_audit( $refresh ) {
	$ability = function_exists( 'wp_get_ability' ) && wp_has_ability( 'rank-math/audit-site-seo' ) ? wp_get_ability( 'rank-math/audit-site-seo' ) : null;
	if ( ! $ability || ( ! $refresh && ! get_option( 'rank_math_seo_analysis_results' ) ) ) {
		return null;
	}
	$audit = $ability->execute( array( 'refresh' => (bool) $refresh ) );
	if ( is_wp_error( $audit ) || ! empty( $audit['error'] ) || empty( $audit['total_tests'] ) ) {
		return null;
	}

	$problems = array();
	foreach ( $audit['findings'] as $finding ) {
		if ( in_array( $finding['status'], array( 'fail', 'warning' ), true ) ) {
			$problems[] = array(
				'id'     => (string) $finding['test_id'],
				'status' => $finding['status'],
				'title'  => wpmc_plain_text( $finding['title'] ),
				'detail' => wpmc_plain_text( $finding['description'] ),
			);
		}
	}
	return array(
		'score'    => (int) $audit['score'],
		'date'     => gmdate( 'c', (int) $audit['last_run_at'] ),
		// Rank Math runs most tests on its own server. Without those the score covers only a few.
		// Its remote_api_status is always "ok" for stored results, so look at the results.
		'complete' => in_array( true, array_column( (array) get_option( 'rank_math_seo_analysis_results' ), 'api_test' ), true ),
		'problems' => $problems,
	);
}
