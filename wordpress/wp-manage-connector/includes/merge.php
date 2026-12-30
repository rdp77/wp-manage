<?php
/**
 * Merges posts about the same subject: the others become drafts, and their
 * addresses redirect to the main one through Rank Math. Nothing is deleted.
 */

defined( 'ABSPATH' ) || exit;

/** On a merged post: where it went, its old address, and its redirection. */
const WPMC_MERGED_META = '_wpmc_merged';

add_action( 'rest_api_init', 'wpmc_register_merge_routes' );

function wpmc_register_merge_routes() {
	$post_id = array(
		'type'    => 'integer',
		'minimum' => 1,
	);

	register_rest_route(
		WPMC_NAMESPACE,
		'/merge-posts',
		array(
			array(
				'methods'             => 'GET',
				'callback'            => 'wpmc_merge_overview',
				'permission_callback' => 'wpmc_can_manage_options',
			),
			array(
				'methods'             => 'POST',
				'callback'            => 'wpmc_merge_posts',
				'permission_callback' => 'wpmc_can_manage_options',
				'args'                => array(
					'targetId'  => $post_id + array( 'required' => true ),
					'sourceIds' => array(
						'type'     => 'array',
						'items'    => $post_id,
						'minItems' => 1,
						'maxItems' => 20,
						'required' => true,
					),
				),
			),
		)
	);

	register_rest_route(
		WPMC_NAMESPACE,
		'/restore-post',
		array(
			'methods'             => 'POST',
			'callback'            => 'wpmc_restore_post',
			'permission_callback' => 'wpmc_can_manage_options',
			'args'                => array( 'id' => $post_id + array( 'required' => true ) ),
		)
	);
}

/** Runs $work with the redirections of Rank Math, and turns everything that goes wrong into a WP_Error. */
function wpmc_with_redirections( callable $work ) {
	if ( ! class_exists( 'RankMath' ) ) {
		return new WP_Error( 'wpmc_no_rank_math', 'Rank Math is not active on this site.', array( 'status' => 409 ) );
	}
	try {
		if ( ! RankMath\Helper::is_module_active( 'redirections' ) ) {
			return new WP_Error( 'wpmc_no_redirections', 'The Redirections module of Rank Math is off. Turn it on in the Rank Math dashboard.', array( 'status' => 409 ) );
		}
		return $work();
	} catch ( Throwable $error ) {
		// These are internal classes of Rank Math, so an update may change them.
		return new WP_Error( 'wpmc_rank_math_failed', 'Rank Math: ' . $error->getMessage(), array( 'status' => 500 ) );
	}
}

/** Every published post, and the posts that were merged. */
function wpmc_merge_overview() {
	if ( ! class_exists( 'RankMath' ) ) {
		return new WP_Error( 'wpmc_no_rank_math', 'Rank Math is not active on this site.', array( 'status' => 409 ) );
	}
	$published = get_posts(
		array(
			'post_status' => 'publish',
			'numberposts' => -1,
		)
	);
	$merged    = get_posts(
		array(
			'post_status' => 'draft',
			'numberposts' => -1,
			'meta_key'    => WPMC_MERGED_META, // phpcs:ignore WordPress.DB.SlowDBQuery
		)
	);
	return array(
		'posts'  => array_map( 'wpmc_mergeable_post', $published ),
		'merged' => array_map( 'wpmc_merged_post', $merged ),
	);
}

function wpmc_mergeable_post( $post ) {
	$text = wpmc_post_text( $post );
	return array(
		'id'           => $post->ID,
		'title'        => wpmc_plain_text( get_the_title( $post ) ),
		'url'          => get_permalink( $post ),
		'focusKeyword' => (string) get_post_meta( $post->ID, 'rank_math_focus_keyword', true ),
		'words'        => count( preg_split( '/\s+/u', $text, -1, PREG_SPLIT_NO_EMPTY ) ),
		'start'        => mb_substr( $text, 0, 200 ),
	);
}

function wpmc_merged_post( $post ) {
	$merge = get_post_meta( $post->ID, WPMC_MERGED_META, true );
	return array(
		'id'          => $post->ID,
		'title'       => wpmc_plain_text( get_the_title( $post ) ),
		'url'         => $merge['url'],
		'targetTitle' => wpmc_plain_text( get_the_title( $merge['target'] ) ),
	);
}

function wpmc_is_published_post( $id ) {
	return 'post' === get_post_type( $id ) && 'publish' === get_post_status( $id );
}

function wpmc_merge_posts( WP_REST_Request $request ) {
	return wpmc_with_redirections(
		static function () use ( $request ) {
			$target  = $request['targetId'];
			$sources = array_unique( $request['sourceIds'] );
			if ( in_array( $target, $sources, true ) ) {
				return new WP_Error( 'wpmc_same_post', 'A post cannot be merged into itself.', array( 'status' => 400 ) );
			}
			// Checked before the first change, so a wrong list changes nothing.
			foreach ( array_merge( array( $target ), $sources ) as $id ) {
				if ( ! wpmc_is_published_post( $id ) ) {
					return new WP_Error( 'wpmc_not_published', "Post {$id} is not a published post any more. Load the page again.", array( 'status' => 409 ) );
				}
			}
			foreach ( $sources as $id ) {
				$error = wpmc_merge_post( $id, $target );
				if ( is_wp_error( $error ) ) {
					return $error;
				}
			}
			return array( 'merged' => $sources );
		}
	);
}

/** @return WP_Error|null */
function wpmc_merge_post( $id, $target ) {
	$url         = get_permalink( $id ); // A draft has no nice address any more.
	$redirection = RankMath\Redirections\Redirection::from(
		array(
			'url_to'      => get_permalink( $target ),
			'header_code' => '301',
		)
	);
	$redirection->set_nocache( true );
	$redirection->add_source( $url, 'exact' );
	$redirection_id = $redirection->save();
	if ( ! $redirection_id ) {
		return new WP_Error( 'wpmc_redirection_failed', "Rank Math could not redirect {$url}.", array( 'status' => 500 ) );
	}
	RankMath\Redirections\Cache::purge_by_object_id( $id, 'post' );

	update_post_meta(
		$id,
		WPMC_MERGED_META,
		array(
			'target'      => $target,
			'url'         => $url,
			'redirection' => $redirection_id,
		)
	);
	$result = wpmc_set_post_status( $id, 'draft' );
	if ( is_wp_error( $result ) ) {
		wpmc_forget_merge( $id, $redirection_id );
		return $result;
	}
	return null;
}

function wpmc_set_post_status( $id, $status ) {
	return wp_update_post(
		array(
			'ID'          => $id,
			'post_status' => $status,
		),
		true
	);
}

function wpmc_forget_merge( $id, $redirection_id ) {
	RankMath\Redirections\DB::delete( $redirection_id );
	delete_post_meta( $id, WPMC_MERGED_META );
}

/** Publishes a merged post at its old address again. */
function wpmc_restore_post( WP_REST_Request $request ) {
	return wpmc_with_redirections(
		static function () use ( $request ) {
			$id    = $request['id'];
			$merge = get_post_meta( $id, WPMC_MERGED_META, true );
			if ( ! $merge ) {
				return new WP_Error( 'wpmc_not_merged', 'This post was not merged through WP Manage.', array( 'status' => 409 ) );
			}
			$result = wpmc_set_post_status( $id, 'publish' );
			if ( is_wp_error( $result ) ) {
				return $result;
			}
			wpmc_forget_merge( $id, $merge['redirection'] );
			return array( 'restored' => get_permalink( $id ) );
		}
	);
}
