<?php
/**
 * What can be done with one video of Shortsmith, and its log. These follow the buttons in wp-admin,
 * whose own handlers only answer a form.
 */

defined( 'ABSPATH' ) || exit;

add_action( 'rest_api_init', 'wpmc_register_shortsmith_video_routes' );

function wpmc_register_shortsmith_video_routes() {
	$video = array(
		'type'      => 'string',
		'minLength' => 1,
		'required'  => true,
	);
	wpmc_add_route(
		'POST',
		'/shortsmith/video',
		'wpmc_shortsmith_change_video',
		array(
			'videoId' => $video,
			'action'  => array(
				'type'     => 'string',
				'enum'     => array( 'publish', 'schedule', 'draft', 'mark-short', 'mark-no-short', 'fetch-transcript', 'fix-language', 'dismiss-change' ),
				'required' => true,
			),
		)
	);
	wpmc_add_route( 'GET', '/shortsmith/video', 'wpmc_shortsmith_video_details', array( 'videoId' => $video ) );
	wpmc_add_route(
		'POST',
		'/shortsmith/transcript',
		'wpmc_shortsmith_save_transcript',
		array(
			'videoId'    => $video,
			'transcript' => array(
				'type'     => 'string',
				'required' => true,
			),
		)
	);
	wpmc_add_route(
		'POST',
		'/shortsmith/cancel-job',
		'wpmc_shortsmith_cancel_job',
		array(
			'id' => array(
				'type'     => 'integer',
				'minimum'  => 1,
				'required' => true,
			),
		)
	);
	wpmc_add_route( 'GET', '/shortsmith/log', 'wpmc_shortsmith_log', wpmc_log_args() );
}

/** Runs $work with the row of a video. */
function wpmc_with_shortsmith_video( $video_id, callable $work ) {
	return wpmc_with_shortsmith(
		static function () use ( $video_id, $work ) {
			global $wpdb;
			$row = $wpdb->get_row( $wpdb->prepare( 'SELECT * FROM ' . Shortsmith\Db::table( 'videos' ) . ' WHERE video_id = %s', $video_id ), ARRAY_A ); // phpcs:ignore WordPress.DB
			return $row ? $work( $row ) : wpmc_shortsmith_refuse( 'This video is not in the list.' );
		}
	);
}

function wpmc_shortsmith_refuse( $message ) {
	return new WP_Error( 'wpmc_shortsmith_refused', $message, array( 'status' => 409 ) );
}

function wpmc_shortsmith_change_video( WP_REST_Request $request ) {
	return wpmc_with_shortsmith_video(
		$request['videoId'],
		static function ( $row ) use ( $request ) {
			switch ( $request['action'] ) {
				case 'publish':
					return wpmc_shortsmith_release( $row, false );
				case 'schedule':
					return wpmc_shortsmith_release( $row, true );
				case 'draft':
					return wpmc_shortsmith_to_draft( $row );
				case 'mark-short':
					return wpmc_shortsmith_mark( $row, true );
				case 'mark-no-short':
					return wpmc_shortsmith_mark( $row, false );
				case 'dismiss-change':
					return wpmc_shortsmith_dismiss_change( $row );
				case 'fetch-transcript':
					return wpmc_shortsmith_fetch_transcript( $row );
				default:
					return wpmc_shortsmith_fix_language( $row );
			}
		}
	);
}

/** The articles that wait as a draft, by language. */
function wpmc_shortsmith_drafts( array $row ) {
	return in_array( $row['status'], Shortsmith\Post_Sync::SYNCED, true ) ? Shortsmith\Publisher::drafts( Shortsmith\Languages::posts_map( $row ) ) : array();
}

function wpmc_shortsmith_release( array $row, $schedule ) {
	$drafts = wpmc_shortsmith_drafts( $row );
	if ( ! $drafts ) {
		return wpmc_shortsmith_refuse( 'This video has no draft articles.' );
	}
	$when = ( new Shortsmith\Publisher() )->release( $drafts, $schedule );
	Shortsmith\Db::update( 'videos', array( 'error' => null ), array( 'id' => (int) $row['id'] ) );
	$languages = strtoupper( implode( ', ', array_keys( $drafts ) ) );
	$message   = $schedule ? "Scheduled for {$when->format( 'Y-m-d H:i' )} ({$languages})." : "Published ({$languages}).";
	Shortsmith\Logger::info( 'released', $message . ' Done with WP Manage.', $row['video_id'], array( 'post_ids' => $drafts ) );
	return array( 'message' => $message );
}

/** Posts in the trash are left alone. */
function wpmc_shortsmith_unpublish( array $posts ) {
	foreach ( $posts as $post_id ) {
		if ( ! in_array( get_post_status( $post_id ), array( 'publish', 'future', 'private' ), true ) ) {
			continue;
		}
		$saved = wp_update_post(
			array(
				'ID'          => $post_id,
				'post_status' => 'draft',
			),
			true
		);
		if ( is_wp_error( $saved ) ) {
			throw new RuntimeException( $saved->get_error_message() );
		}
	}
}

function wpmc_shortsmith_to_draft( array $row ) {
	if ( ! in_array( $row['status'], array( 'published', 'scheduled' ), true ) ) {
		return wpmc_shortsmith_refuse( 'This video has no published or scheduled articles.' );
	}
	wpmc_shortsmith_unpublish( Shortsmith\Languages::posts_map( $row ) );
	Shortsmith\Db::update( 'videos', array( 'status' => 'drafted' ), array( 'id' => (int) $row['id'] ) );
	Shortsmith\Logger::info( 'pulled_to_draft', 'All articles of this video were moved to draft with WP Manage.', $row['video_id'] );
	return array( 'message' => 'The articles are drafts now.' );
}

/** Corrects the detection of Shorts. Articles are never deleted, they become drafts. */
function wpmc_shortsmith_mark( array $row, $is_short ) {
	global $wpdb;
	if ( ( 'skipped' === $row['status'] ) !== $is_short ) {
		return wpmc_shortsmith_refuse( 'This video is marked like that already.' );
	}
	if ( 'processing' === $row['status'] && Shortsmith\Lock::held() ) {
		return wpmc_shortsmith_refuse( 'The article of this video is being written. Try again when that is done.' );
	}
	$posts = Shortsmith\Languages::posts_map( $row );
	$data  = $is_short
		? array(
			'is_short' => 1,
			'status'   => $posts ? 'drafted' : 'pending',
			'attempts' => 0,
			'error'    => null,
		)
		: array(
			'is_short'   => 0,
			'status'     => 'skipped',
			'publish_at' => null,
			'error'      => 'Marked manually: not a Short.',
		);
	// With the old status: a job may have started on this video just now.
	$changed = $wpdb->update(
		Shortsmith\Db::table( 'videos' ),
		$data + array( 'updated_at' => Shortsmith\Db::now() ),
		array(
			'video_id' => $row['video_id'],
			'status'   => $row['status'],
		)
	);
	if ( ! $changed ) {
		return wpmc_shortsmith_refuse( 'The status of this video just changed. Try again.' );
	}
	if ( ! $is_short ) {
		Shortsmith\Jobs::remove_video( $row['video_id'] );
		wpmc_shortsmith_unpublish( $posts );
	}
	$message = $is_short ? 'Marked as a Short.' : 'Marked as not a Short.';
	Shortsmith\Logger::info( 'type_marked', $message . ' Done with WP Manage.', $row['video_id'], array( 'post_ids' => $posts ) );
	return array( 'message' => $message );
}

/** Forgets that the title on YouTube changed. The articles stay as they are. */
function wpmc_shortsmith_dismiss_change( array $row ) {
	if ( 'changed' !== $row['remote_state'] ) {
		return wpmc_shortsmith_refuse( 'The title of this video did not change.' );
	}
	Shortsmith\Db::update( 'videos', array( 'remote_state' => 'ok' ), array( 'id' => (int) $row['id'] ) );
	return array( 'message' => 'The title change was dismissed.' );
}

function wpmc_shortsmith_fetch_transcript( array $row ) {
	$found = Shortsmith\Transcripts::ensure( $row, true );
	if ( '' === $found['text'] ) {
		return wpmc_shortsmith_refuse( 'Supadata is not set up in the Shortsmith settings.' );
	}
	return array( 'message' => 'Transcript saved: ' . Shortsmith\Quality_Gate::word_count( $found['text'] ) . ' words.' );
}

function wpmc_shortsmith_fix_language( array $row ) {
	$posts = Shortsmith\Languages::posts_map( $row );
	if ( ! $posts || ! Shortsmith\Polylang_Bridge::active() ) {
		return wpmc_shortsmith_refuse( 'This needs Polylang, and a video with articles.' );
	}
	$lines = Shortsmith\Polylang_Bridge::repair( $posts );
	Shortsmith\Logger::info( 'polylang_repair', 'Article language fix ran with WP Manage.', $row['video_id'] );
	$failed = preg_grep( '/FAILED/', $lines );
	return $failed ? wpmc_shortsmith_refuse( implode( ' ', $failed ) ) : array( 'message' => implode( ' ', $lines ) );
}

/** What is too large for the list: the transcript, and the articles of a test run. */
function wpmc_shortsmith_video_details( WP_REST_Request $request ) {
	return wpmc_with_shortsmith_video(
		$request['videoId'],
		static function ( $row ) {
			$articles = 'dryrun' === $row['status'] ? array_filter( (array) json_decode( (string) $row['payload'], true ), 'is_array' ) : array();
			$preview  = array();
			foreach ( $articles as $language => $article ) {
				$preview[] = array(
					'language'    => (string) $language,
					'title'       => (string) ( $article['title'] ?? '' ),
					'description' => (string) ( $article['meta_description'] ?? '' ),
					'text'        => Shortsmith\Quality_Gate::plain( (string) ( $article['content_html'] ?? '' ) ),
				);
			}
			return array(
				'transcript' => (string) $row['transcript'],
				'canEdit'    => wpmc_shortsmith_can_write( $row ),
				'preview'    => $preview,
			);
		}
	);
}

function wpmc_shortsmith_save_transcript( WP_REST_Request $request ) {
	return wpmc_with_shortsmith_video(
		$request['videoId'],
		static function ( $row ) use ( $request ) {
			if ( ! wpmc_shortsmith_can_write( $row ) ) {
				return wpmc_shortsmith_refuse( 'This video is busy, or already has an article.' );
			}
			Shortsmith\Db::update(
				'videos',
				array(
					'transcript'        => sanitize_textarea_field( $request['transcript'] ),
					'transcript_source' => 'manual',
					'transcript_at'     => Shortsmith\Db::now(),
				),
				array( 'id' => (int) $row['id'] )
			);
			return array( 'message' => 'Transcript saved.' );
		}
	);
}

function wpmc_shortsmith_cancel_job( WP_REST_Request $request ) {
	return wpmc_with_shortsmith(
		static function () use ( $request ) {
			return Shortsmith\Jobs::cancel( $request['id'] ) ? array( 'message' => 'Cancelled.' ) : wpmc_shortsmith_refuse( 'This job has started already, or was cancelled before.' );
		}
	);
}

function wpmc_shortsmith_log( WP_REST_Request $request ) {
	return wpmc_with_shortsmith(
		static function () use ( $request ) {
			global $wpdb;
			$table = Shortsmith\Db::table( 'logs' );
			$where = '' === $request['level'] ? '' : $wpdb->prepare( 'WHERE level = %s', $request['level'] );
			// phpcs:disable WordPress.DB
			$total = (int) $wpdb->get_var( "SELECT COUNT(*) FROM {$table} {$where}" );
			$pages = max( 1, (int) ceil( $total / WPMC_LOG_PER_PAGE ) );
			$page  = min( $request['page'], $pages );
			$rows  = $wpdb->get_results( $wpdb->prepare( "SELECT * FROM {$table} {$where} ORDER BY id DESC LIMIT %d OFFSET %d", WPMC_LOG_PER_PAGE, ( $page - 1 ) * WPMC_LOG_PER_PAGE ), ARRAY_A );
			// phpcs:enable
			return array(
				'total'   => $total,
				'page'    => $page,
				'pages'   => $pages,
				'entries' => array_map(
					static function ( $row ) {
						return wpmc_log_entry( $row, $row['video_id'], $row['context'] );
					},
					$rows
				),
			);
		}
	);
}
