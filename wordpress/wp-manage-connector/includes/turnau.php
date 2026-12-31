<?php
/**
 * Reads Turnau, adds keywords, and starts articles.
 */

defined( 'ABSPATH' ) || exit;

const WPMC_TURNAU_HOOK = 'wpmc_turnau_write';

add_action( 'rest_api_init', 'wpmc_register_turnau_routes' );
add_action( WPMC_TURNAU_HOOK, 'wpmc_turnau_write_now' );

function wpmc_register_turnau_routes() {
	register_rest_route(
		WPMC_NAMESPACE,
		'/turnau',
		array(
			'methods'             => 'GET',
			'callback'            => 'wpmc_turnau',
			'permission_callback' => 'wpmc_can_manage_options',
			'args'                => array(
				'status' => array(
					'type'    => 'string',
					'enum'    => array( '', 'idea', 'queued', 'processing', 'done', 'failed', 'duplicate' ),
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
		'/turnau/keywords',
		array(
			'methods'             => 'POST',
			'callback'            => 'wpmc_turnau_add',
			'permission_callback' => 'wpmc_can_manage_options',
			'args'                => array(
				'keywords' => array(
					'type'        => 'string',
					'minLength'   => 1,
					'required'    => true,
					'description' => 'One keyword per line, with an optional "| what the article should cover".',
				),
				'queue'    => array(
					'type'    => 'boolean',
					'default' => false,
				),
			),
		)
	);

	register_rest_route(
		WPMC_NAMESPACE,
		'/turnau/write',
		array(
			'methods'             => 'POST',
			'callback'            => 'wpmc_turnau_write',
			'permission_callback' => 'wpmc_can_manage_options',
			'args'                => array(
				'id' => array(
					'type'     => 'integer',
					'minimum'  => 1,
					'required' => true,
				),
			),
		)
	);

	register_rest_route(
		WPMC_NAMESPACE,
		'/turnau/retry',
		array(
			'methods'             => 'POST',
			'callback'            => 'wpmc_turnau_retry',
			'permission_callback' => 'wpmc_can_manage_options',
		)
	);
}

/** Runs $work with Turnau, and turns everything that goes wrong into a WP_Error. */
function wpmc_with_turnau( callable $work ) {
	if ( ! defined( 'TURNAU_VERSION' ) ) {
		return new WP_Error( 'wpmc_no_turnau', 'Turnau is not active on this site.', array( 'status' => 409 ) );
	}
	try {
		return $work();
	} catch ( Throwable $error ) {
		// These are internal classes of Turnau, so an update may change them.
		return new WP_Error( 'wpmc_turnau_failed', 'Turnau: ' . $error->getMessage(), array( 'status' => 500 ) );
	}
}

function wpmc_turnau( WP_REST_Request $request ) {
	return wpmc_with_turnau(
		static function () use ( $request ) {
			$counts  = Turnau\Keywords::counts();
			$current = Turnau\Queue::current();
			$usage   = Turnau\Ai::usage();
			$list    = Turnau\Keywords::page(
				array(
					'status' => $request['status'],
					'search' => '',
					'page'   => 1,
					'per'    => $request['limit'],
				),
				$counts
			);
			return array(
				'version'      => TURNAU_VERSION,
				'problem'      => wpmc_turnau_problem(),
				'automatic'    => (bool) Turnau\Settings::get( 'auto' ),
				'mode'         => Turnau\Settings::get( 'mode' ),
				'current'      => $current ? array(
					'keyword' => $current['keyword'],
					'step'    => $current['text'],
				) : null,
				'writtenToday' => Turnau\Keywords::written_today(),
				'dailyLimit'   => (int) Turnau\Settings::get( 'daily_limit' ),
				'tokens'       => $usage['in'] + $usage['out'],
				'tokenBudget'  => (int) Turnau\Settings::get( 'token_budget' ),
				'counts'       => $counts,
				'ideas'        => wpmc_turnau_ideas(),
				'keywords'     => array_map( 'wpmc_turnau_keyword', $list['rows'] ),
			);
		}
	);
}

/** Why Turnau cannot write now, or ''. */
function wpmc_turnau_problem() {
	return '' === (string) Turnau\Settings::get( 'ai_model' ) ? 'No AI model is chosen in the Turnau settings.' : Turnau\Queue::blocked();
}

function wpmc_turnau_keyword( array $row ) {
	return array(
		'id'       => (int) $row['id'],
		'keyword'  => $row['keyword'],
		'status'   => $row['status'],
		'score'    => (int) $row['score'],
		'message'  => (string) $row['message'],
		'canWrite' => 'queued' === $row['status'] || Turnau\Keywords::can_queue( $row ),
		'starting' => (bool) wp_next_scheduled( WPMC_TURNAU_HOOK, array( (int) $row['id'] ) ),
		'article'  => $row['post'] ? wpmc_article( (int) $row['post_id'] ) : null,
	);
}

function wpmc_turnau_add( WP_REST_Request $request ) {
	return wpmc_with_turnau(
		static function () use ( $request ) {
			return Turnau\Keywords::add( $request['keywords'], '', $request['queue'] );
		}
	);
}

/** Puts every failed keyword back in the queue. */
function wpmc_turnau_retry() {
	return wpmc_with_turnau(
		static function () {
			if ( method_exists( 'Turnau\Keywords', 'retry_failed' ) ) {
				return array( 'queued' => Turnau\Keywords::retry_failed() );
			}
			return array( 'queued' => wpmc_turnau_queue_failed() );
		}
	);
}

/** For Turnau before 0.4.2. "Write anyway" stays on for the keywords that had it. */
function wpmc_turnau_queue_failed() {
	$counts = Turnau\Keywords::counts();
	$failed = Turnau\Keywords::page(
		array(
			'status' => 'failed',
			'search' => '',
			'page'   => 1,
			'per'    => max( 1, $counts['failed'] ),
		),
		$counts
	);
	$forced = array_filter( array_column( $failed['rows'], 'forced', 'id' ) );
	$ids    = array_map( 'intval', array_column( $failed['rows'], 'id' ) );
	return Turnau\Keywords::queue( array_diff( $ids, array_keys( $forced ) ) ) + Turnau\Keywords::queue( array_keys( $forced ), true );
}

/** Starts one article in the background, because writing it can take minutes. */
function wpmc_turnau_write( WP_REST_Request $request ) {
	return wpmc_with_turnau(
		static function () use ( $request ) {
			$id      = $request['id'];
			$problem = wpmc_turnau_problem();
			if ( '' !== $problem ) {
				return new WP_Error( 'wpmc_turnau_blocked', 'Turnau: ' . $problem, array( 'status' => 409 ) );
			}
			if ( Turnau\Lock::held() ) {
				return new WP_Error( 'wpmc_turnau_busy', 'Turnau is busy with something else. Try again when it is done.', array( 'status' => 409 ) );
			}
			$row = Turnau\Keywords::get( $id );
			if ( ! $row || ( 'queued' !== $row['status'] && ! Turnau\Keywords::queue( array( $id ) ) ) ) {
				return new WP_Error( 'wpmc_turnau_not_writable', 'This keyword cannot be written now. It may be gone, or already have an article.', array( 'status' => 409 ) );
			}
			if ( ! wp_next_scheduled( WPMC_TURNAU_HOOK, array( $id ) ) ) {
				$scheduled = wp_schedule_single_event( time(), WPMC_TURNAU_HOOK, array( $id ), true );
				if ( is_wp_error( $scheduled ) ) {
					return $scheduled;
				}
			}
			spawn_cron();
			return array( 'started' => $id );
		}
	);
}

/** Turnau saves the result with the keyword and in its log. */
function wpmc_turnau_write_now( $id ) {
	if ( defined( 'TURNAU_VERSION' ) ) {
		Turnau\Queue::run( (int) $id );
	}
}
