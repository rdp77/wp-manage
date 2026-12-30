<?php
/**
 * Lists content with its Rank Math fields, to improve them.
 */

defined( 'ABSPATH' ) || exit;

add_action( 'rest_api_init', 'wpmc_register_seo_posts_routes' );

function wpmc_register_seo_posts_routes() {
	register_rest_route(
		WPMC_NAMESPACE,
		'/seo-posts',
		array(
			'methods'             => 'GET',
			'callback'            => 'wpmc_seo_posts',
			'permission_callback' => 'wpmc_can_manage_options',
			'args'                => array(
				'ids'     => array(
					'type'        => 'array',
					'items'       => array( 'type' => 'integer' ),
					'default'     => array(),
					'description' => 'Only these posts. Empty = those with a low score, the lowest first.',
				),
				'content' => array(
					'type'        => 'boolean',
					'default'     => false,
					'description' => 'Add the start of the text of each post.',
				),
			),
		)
	);
}

function wpmc_seo_posts( WP_REST_Request $request ) {
	if ( ! class_exists( 'RankMath' ) ) {
		return new WP_Error( 'wpmc_no_rank_math', 'Rank Math is not active on this site.', array( 'status' => 409 ) );
	}
	$posts = $request['ids'] ? get_posts(
		array(
			'post_type'   => 'any',
			'post_status' => 'publish',
			'include'     => $request['ids'],
		)
	) : wpmc_low_score_posts( 100 );
	return array(
		'posts' => array_map(
			static function ( $post ) use ( $request ) {
				return wpmc_seo_post( $post ) + ( $request['content'] ? array( 'content' => wpmc_text_excerpt( $post ) ) : array() );
			},
			$posts
		),
	);
}

/** Published content that Rank Math does not score as good, the lowest first. */
function wpmc_low_score_posts( $limit ) {
	return get_posts(
		array(
			'post_type'      => array_values( array_diff( get_post_types( array( 'public' => true ) ), array( 'attachment' ) ) ),
			'post_status'    => 'publish',
			'posts_per_page' => $limit,
			'orderby'        => 'meta_value_num',
			'order'          => 'ASC',
			'meta_key'       => 'rank_math_seo_score', // phpcs:ignore WordPress.DB.SlowDBQuery
			'meta_query'     => array( // phpcs:ignore WordPress.DB.SlowDBQuery
				array(
					'key'     => 'rank_math_seo_score',
					'value'   => array( 0, 80 ),
					'compare' => 'BETWEEN',
					'type'    => 'NUMERIC',
				),
			),
		)
	);
}

function wpmc_seo_post( $post ) {
	return array(
		'id'      => $post->ID,
		'title'   => wpmc_plain_text( get_the_title( $post ) ),
		'url'     => get_permalink( $post ),
		'editUrl' => get_edit_post_link( $post, 'raw' ),
		'score'   => (int) get_post_meta( $post->ID, 'rank_math_seo_score', true ),
		'seo'     => array(
			'title'        => (string) get_post_meta( $post->ID, 'rank_math_title', true ),
			'description'  => (string) get_post_meta( $post->ID, 'rank_math_description', true ),
			'focusKeyword' => (string) get_post_meta( $post->ID, 'rank_math_focus_keyword', true ),
		),
	);
}

/** Enough of the text to know what the page is about. */
function wpmc_text_excerpt( $post ) {
	return mb_substr( wpmc_post_text( $post ), 0, 4000 );
}

/** The text of a post without markup. */
function wpmc_post_text( $post ) {
	// The space keeps the last word of a paragraph apart from the first of the next.
	$text = wpmc_plain_text( str_replace( '<', ' <', strip_shortcodes( $post->post_content ) ) );
	return (string) preg_replace( '/\s+/u', ' ', $text );
}
