<?php
/**
 * Reads Shortsmith, and adds jobs to its queue.
 */

defined( 'ABSPATH' ) || exit;

add_action( 'rest_api_init', 'wpmc_register_shortsmith_routes' );

function wpmc_register_shortsmith_routes() {
	wpmc_add_route(
		'GET',
		'/shortsmith',
		'wpmc_shortsmith',
		array(
			'status' => array(
				'type'    => 'string',
				'enum'    => array( '', 'pending', 'processing', 'needs_transcript', 'published', 'scheduled', 'drafted', 'dryrun', 'failed', 'duplicate', 'skipped' ),
				'default' => '',
			),
			'search' => array(
				'type'              => 'string',
				'maxLength'         => 200,
				'default'           => '',
				'sanitize_callback' => 'sanitize_text_field',
			),
			'page'   => array(
				'type'    => 'integer',
				'minimum' => 1,
				'default' => 1,
			),
			'limit'  => array(
				'type'    => 'integer',
				'minimum' => 1,
				'maximum' => 100,
				'default' => 20,
			),
		)
	);

	wpmc_add_route(
		'POST',
		'/shortsmith/jobs',
		'wpmc_shortsmith_add_job',
		array(
			'kind'    => array(
				'type'     => 'string',
				'enum'     => array( 'run', 'fetch', 'complete', 'refresh' ),
				'required' => true,
			),
			'videoId' => array(
				'type'        => 'string',
				'default'     => '',
				'description' => 'Not for "fetch". Empty = the next videos that wait, or every video for "complete" and "refresh".',
			),
			'withoutAi' => array(
				'type'        => 'boolean',
				'default'     => false,
				'description' => 'Only for "run" with a video: make the article from the transcript.',
			),
			'test'    => array(
				'type'        => 'boolean',
				'default'     => false,
				'description' => 'Only for "run": keep the result as a preview, without an article.',
			),
			'mode'    => array(
				'type'        => 'string',
				'enum'        => array( '', 'saved', 'anyway' ),
				'default'     => '',
				'description' => 'Only for "run" with a video: "saved" makes the article of a test run, "anyway" writes one although a similar article exists.',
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
			if ( '' !== $request['search'] ) {
				$like   = '%' . $wpdb->esc_like( $request['search'] ) . '%';
				$where .= $wpdb->prepare( ' AND ( title LIKE %s OR video_id LIKE %s )', $like, $like );
			}
			// phpcs:disable WordPress.DB
			$counts = $wpdb->get_results( "SELECT status, COUNT(*) AS total FROM {$table} GROUP BY status", ARRAY_A );
			$total  = (int) $wpdb->get_var( "SELECT COUNT(*) FROM {$table} WHERE {$where}" );
			$pages  = max( 1, (int) ceil( $total / $request['limit'] ) );
			$page   = min( $request['page'], $pages );
			$videos = $wpdb->get_results(
				$wpdb->prepare(
					"SELECT video_id, title, status, error, published_at, posts_json, post_id_id, post_id_en, transcript, model, prompt_version, remote_state, payload <> '' AS has_payload
					FROM {$table} WHERE {$where} ORDER BY published_at DESC, id DESC LIMIT %d OFFSET %d",
					$request['limit'],
					( $page - 1 ) * $request['limit']
				),
				ARRAY_A
			);
			// phpcs:enable

			$progress = Shortsmith\Progress::get();
			$jobs     = wpmc_shortsmith_jobs();
			$usage    = Shortsmith\Usage::month();
			$next     = Shortsmith\Scheduler::next_run();
			$last     = (int) get_option( 'shortsmith_last_run', 0 );
			return array(
				'version'     => SHORTSMITH_VERSION,
				'problem'     => wpmc_shortsmith_problem(),
				'automatic'   => (bool) Shortsmith\Settings::get( 'enabled' ),
				'running'     => (bool) $progress['running'],
				'message'     => (string) $progress['message'],
				'waiting'     => array_column( $jobs, 'label' ),
				'jobs'        => $jobs,
				'outdated'    => Shortsmith\Pipeline::outdated_count(),
				'skipsEdited' => class_exists( 'Shortsmith\Manual_Edits' ),
				'google'      => wpmc_shortsmith_google(),
				'total'       => $total,
				'page'        => $page,
				'pages'       => $pages,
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

/** The waiting jobs, oldest first. Jobs::waiting() of Shortsmith 0.23.0 finds none while another job runs. */
function wpmc_shortsmith_jobs() {
	global $wpdb;
	$jobs   = Shortsmith\Db::table( 'jobs' );
	$videos = Shortsmith\Db::table( 'videos' );
	$where  = Shortsmith\Lock::held() ? 'WHERE j.attempts = 0' : '';
	$rows   = $wpdb->get_results( "SELECT j.*, v.title FROM {$jobs} j LEFT JOIN {$videos} v ON v.video_id = j.video_id AND j.video_id <> '' {$where} ORDER BY j.id", ARRAY_A ); // phpcs:ignore WordPress.DB
	return array_map(
		static function ( $job ) {
			return array(
				'id'    => (int) $job['id'],
				'label' => Shortsmith\Jobs::label( $job ),
			);
		},
		$rows
	);
}

function wpmc_shortsmith_video( array $row ) {
	$posts    = Shortsmith\Languages::posts_map( $row );
	$google   = wpmc_shortsmith_google_numbers();
	$articles = array();
	foreach ( $posts as $language => $post_id ) {
		$article = wpmc_article( $post_id );
		if ( $article ) {
			$articles[] = $article + array(
				'language' => $language,
				'google'   => $google[ $post_id ] ?? null,
			);
		}
	}
	$has_articles = $posts && in_array( $row['status'], Shortsmith\Post_Sync::SYNCED, true );
	$can_write    = wpmc_shortsmith_can_write( $row );
	$has_preview  = 'dryrun' === $row['status'] && $row['has_payload'];
	return array(
		'canUsePreview'    => $can_write && $has_preview && wpmc_shortsmith_has_modes(),
		'canWriteAnyway'   => $can_write && 'duplicate' === $row['status'] && wpmc_shortsmith_has_modes(),
		'editedLanguages'  => class_exists( 'Shortsmith\Manual_Edits' ) ? array_keys( Shortsmith\Manual_Edits::of( $posts ) ) : array(),
		'youtube'          => (string) $row['remote_state'],
		'transcriptWords'  => Shortsmith\Quality_Gate::word_count( (string) $row['transcript'] ),
		'hasPreview'       => $has_preview,
		'hasDrafts'        => (bool) wpmc_shortsmith_drafts( $row ),
		'missingLanguages' => $has_articles ? Shortsmith\Languages::missing( Shortsmith\Languages::targets(), $posts ) : array(),
		'isOutdated'       => wpmc_shortsmith_is_outdated( $row, $posts ),
		'canFixLanguage'   => $posts && Shortsmith\Polylang_Bridge::active(),
		'videoId'  => $row['video_id'],
		'title'    => '' !== (string) $row['title'] ? $row['title'] : $row['video_id'],
		'status'   => $row['status'],
		'message'  => (string) $row['error'],
		'canWrite' => $can_write,
		'articles' => $articles,
	);
}

/** Older versions ignore these modes, and would write the article with AI. */
function wpmc_shortsmith_has_modes() {
	return version_compare( SHORTSMITH_VERSION, '0.25.0', '>=' );
}

/** Clicks, impressions and position of the last 28 days, by post ID. */
function wpmc_shortsmith_google_numbers() {
	$has_numbers = class_exists( 'Shortsmith\Search_Console' ) && Shortsmith\Search_Console::enabled();
	return $has_numbers ? Shortsmith\Search_Console::stored()['posts'] : array();
}

/** The published articles that a better text helps the most, or null when Search Console is not set up. */
function wpmc_shortsmith_google() {
	if ( ! class_exists( 'Shortsmith\Search_Console' ) || ! Shortsmith\Search_Console::enabled() ) {
		return null;
	}
	$stored = Shortsmith\Search_Console::stored();
	$close  = array();
	foreach ( Shortsmith\Search_Console::close_to_top( $stored['posts'] ) as $post_id => $numbers ) {
		$article = wpmc_article( $post_id );
		if ( $article && 'publish' === $article['status'] ) {
			$close[] = $article + array( 'google' => $numbers );
		}
	}
	return array(
		'updatedAt'  => $stored['at'] ? gmdate( 'c', $stored['at'] ) : null,
		'error'      => (string) $stored['error'],
		'closeToTop' => $close,
	);
}

/** Written by AI with an older prompt than the present one. */
function wpmc_shortsmith_is_outdated( array $row, array $posts ) {
	return $posts && '' !== (string) $row['model'] && Shortsmith\Prompt::VERSION !== (string) $row['prompt_version'] && in_array( $row['status'], Shortsmith\Post_Sync::SYNCED, true );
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
			$video_id = 'fetch' === $request['kind'] ? '' : $request['videoId'];
			// A test result needs no AI, so a used-up budget is no problem.
			$problem  = 'saved' === $request['mode'] ? '' : wpmc_shortsmith_problem();
			if ( '' !== $problem ) {
				return new WP_Error( 'wpmc_shortsmith_blocked', 'Shortsmith: ' . $problem, array( 'status' => 409 ) );
			}
			$refused = wpmc_shortsmith_job_problem( $request['kind'], $video_id, $request['mode'] );
			if ( '' !== $refused ) {
				return new WP_Error( 'wpmc_shortsmith_not_writable', $refused, array( 'status' => 409 ) );
			}
			$job = array(
				'kind'     => $request['kind'],
				'video_id' => $video_id,
			);
			if ( 'run' === $request['kind'] ) {
				$job['dry'] = (int) $request['test'];
				if ( '' !== $request['mode'] ) {
					$job['dry']  = 0;
					$job['mode'] = $request['mode'];
				} elseif ( '' !== $video_id && $request['withoutAi'] ) {
					$job['mode'] = 'plain';
				}
			}
			$added = Shortsmith\Jobs::add( $job );
			Shortsmith\Scheduler::kick();
			// False means that the same job was waiting or running already.
			return array( 'added' => $added );
		}
	);
}

/** Why this job makes no sense, or ''. */
function wpmc_shortsmith_job_problem( $kind, $video_id, $mode ) {
	global $wpdb;
	if ( '' !== $mode && ( 'run' !== $kind || '' === $video_id ) ) {
		return 'This needs one video.';
	}
	if ( '' !== $mode && ! wpmc_shortsmith_has_modes() ) {
		return 'This needs Shortsmith 0.25.0 or newer. Update it first.';
	}
	if ( '' === $video_id ) {
		return 'refresh' === $kind && ! Shortsmith\Pipeline::outdated_count() ? 'All articles are up to date.' : '';
	}
	$row = $wpdb->get_row( $wpdb->prepare( "SELECT status, model, prompt_version, posts_json, post_id_id, post_id_en, payload <> '' AS has_payload FROM " . Shortsmith\Db::table( 'videos' ) . ' WHERE video_id = %s', $video_id ), ARRAY_A ); // phpcs:ignore WordPress.DB
	if ( ! $row ) {
		return 'This video is not in the list.';
	}
	$posts = Shortsmith\Languages::posts_map( $row );
	if ( 'complete' === $kind ) {
		return $posts && Shortsmith\Languages::missing( Shortsmith\Languages::targets(), $posts ) ? '' : 'This video has no article yet, or has every language already.';
	}
	if ( 'refresh' === $kind ) {
		return wpmc_shortsmith_is_outdated( $row, $posts ) ? '' : 'The article of this video is up to date, or was not written by AI.';
	}
	if ( 'saved' === $mode && ! ( 'dryrun' === $row['status'] && $row['has_payload'] ) ) {
		return 'This video has no test result any more. Test it again, or write the article.';
	}
	if ( 'anyway' === $mode && 'duplicate' !== $row['status'] ) {
		return 'This video is not marked as a duplicate any more.';
	}
	return wpmc_shortsmith_can_write( $row ) ? '' : 'This video cannot be written now. It may be busy, or already have an article.';
}
