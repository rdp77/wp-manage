<?php
/**
 * Reads Shortsmith, and adds jobs to its queue.
 */

defined( 'ABSPATH' ) || exit;

add_action( 'rest_api_init', 'wpmc_register_shortsmith_routes' );

function wpmc_register_shortsmith_routes() {
	register_rest_route(
		WPMC_NAMESPACE,
		'/shortsmith',
		array(
			'methods'             => 'GET',
			'callback'            => 'wpmc_shortsmith',
			'permission_callback' => 'wpmc_can_manage_options',
			'args'                => array(
				'status' => array(
					'type'    => 'string',
					'enum'    => array( '', 'pending', 'processing', 'needs_transcript', 'published', 'scheduled', 'drafted', 'dryrun', 'failed', 'duplicate', 'skipped' ),
					'default' => '',
				),
				'limit'  => array(
					'type'    => 'integer',
					'minimum' => 1,
					'maximum' => 100,
					'default' => 20,
				),
			),
		)
	);

	register_rest_route(
		WPMC_NAMESPACE,
		'/shortsmith/jobs',
		array(
			'methods'             => 'POST',
			'callback'            => 'wpmc_shortsmith_add_job',
			'permission_callback' => 'wpmc_can_manage_options',
			'args'                => array(
				'kind'    => array(
					'type'     => 'string',
					'enum'     => array( 'run', 'fetch' ),
					'required' => true,
				),
				'videoId' => array(
					'type'        => 'string',
					'default'     => '',
					'description' => 'Only for "run": write the articles of this video. Empty = the next videos that wait.',
				),
			),
		)
	);
}

/** Runs $work with Shortsmith, and turns everything that goes wrong into a WP_Error. */
function wpmc_with_shortsmith( callable $work ) {
	if ( ! defined( 'SHORTSMITH_VERSION' ) ) {
		return new WP_Error( 'wpmc_no_shortsmith', 'Shortsmith is not active on this site.', array( 'status' => 409 ) );
	}
	try {
		return $work();
	} catch ( Throwable $error ) {
		// These are internal classes of Shortsmith, so an update may change them.
		return new WP_Error( 'wpmc_shortsmith_failed', 'Shortsmith: ' . $error->getMessage(), array( 'status' => 500 ) );
	}
}

function wpmc_shortsmith( WP_REST_Request $request ) {
	return wpmc_with_shortsmith(
		static function () use ( $request ) {
			global $wpdb;
			$table = Shortsmith\Db::table( 'videos' );
			// Videos that are no Shorts are "skipped", so they are listed only on request.
			$where = '' === $request['status'] ? "status <> 'skipped'" : $wpdb->prepare( 'status = %s', $request['status'] );
			// phpcs:disable WordPress.DB
			$counts = $wpdb->get_results( "SELECT status, COUNT(*) AS total FROM {$table} GROUP BY status", ARRAY_A );
			$videos = $wpdb->get_results(
				$wpdb->prepare(
					"SELECT video_id, title, status, error, published_at, posts_json, post_id_id, post_id_en
					FROM {$table} WHERE {$where} ORDER BY published_at DESC, id DESC LIMIT %d",
					$request['limit']
				),
				ARRAY_A
			);
			// phpcs:enable

			$progress = Shortsmith\Progress::get();
			$usage    = Shortsmith\Usage::month();
			$next     = Shortsmith\Scheduler::next_run();
			$last     = (int) get_option( 'shortsmith_last_run', 0 );
			return array(
				'version'     => SHORTSMITH_VERSION,
				'problem'     => wpmc_shortsmith_problem(),
				'automatic'   => (bool) Shortsmith\Settings::get( 'enabled' ),
				'running'     => (bool) $progress['running'],
				'message'     => (string) $progress['message'],
				'waiting'     => array_map( array( 'Shortsmith\Jobs', 'label' ), Shortsmith\Jobs::waiting() ),
				'nextRun'     => $next ? gmdate( 'c', $next ) : null,
				'lastRun'     => $last ? gmdate( 'c', $last ) : null,
				'tokens'      => $usage['in'] + $usage['out'],
				'tokenBudget' => Shortsmith\Usage::budget(),
				'counts'      => (object) array_map( 'intval', array_column( $counts, 'total', 'status' ) ),
				'videos'      => array_map( 'wpmc_shortsmith_video', $videos ),
			);
		}
	);
}

/** Why Shortsmith cannot work now, or ''. */
function wpmc_shortsmith_problem() {
	if ( '' === trim( (string) Shortsmith\Settings::get( 'channel_id' ) ) ) {
		return 'No YouTube channel is set in the Shortsmith settings.';
	}
	$missing = Shortsmith\Settings::missing_secrets();
	if ( $missing ) {
		return 'Missing in the Shortsmith settings: ' . implode( ', ', $missing ) . '.';
	}
	return Shortsmith\Usage::exceeded() ? 'The monthly token budget is used up.' : '';
}

function wpmc_shortsmith_video( array $row ) {
	$posts    = Shortsmith\Languages::posts_map( $row );
	$articles = array();
	foreach ( $posts as $language => $post_id ) {
		$article = wpmc_article( $post_id );
		if ( $article ) {
			$articles[] = array( 'language' => $language ) + $article;
		}
	}
	return array(
		'videoId'  => $row['video_id'],
		'title'    => '' !== (string) $row['title'] ? $row['title'] : $row['video_id'],
		'status'   => $row['status'],
		'message'  => (string) $row['error'],
		'canWrite' => wpmc_shortsmith_can_write( $row ),
		'articles' => $articles,
	);
}

/** Only a video without articles that no live run is working on. */
function wpmc_shortsmith_can_write( array $row ) {
	$busy = 'processing' === $row['status'] && Shortsmith\Lock::held();
	return ! $busy && Shortsmith\Ajax::can_process( $row['status'], Shortsmith\Languages::posts_map( $row ) );
}

/** Adds a job. Shortsmith works through its queue in the background. */
function wpmc_shortsmith_add_job( WP_REST_Request $request ) {
	return wpmc_with_shortsmith(
		static function () use ( $request ) {
			global $wpdb;
			$video_id = 'run' === $request['kind'] ? $request['videoId'] : '';
			$problem  = wpmc_shortsmith_problem();
			if ( '' !== $problem ) {
				return new WP_Error( 'wpmc_shortsmith_blocked', 'Shortsmith: ' . $problem, array( 'status' => 409 ) );
			}
			if ( '' !== $video_id ) {
				$row = $wpdb->get_row( $wpdb->prepare( 'SELECT status, posts_json, post_id_id, post_id_en FROM ' . Shortsmith\Db::table( 'videos' ) . ' WHERE video_id = %s', $video_id ), ARRAY_A ); // phpcs:ignore WordPress.DB
				if ( ! $row || ! wpmc_shortsmith_can_write( $row ) ) {
					return new WP_Error( 'wpmc_shortsmith_not_writable', 'This video cannot be written now. It may be unknown, busy, or already have an article.', array( 'status' => 409 ) );
				}
			}
			$added = Shortsmith\Jobs::add(
				array(
					'kind'     => $request['kind'],
					'video_id' => $video_id,
				)
			);
			Shortsmith\Scheduler::kick();
			// False means that the same job was waiting or running already.
			return array( 'added' => $added );
		}
	);
}
