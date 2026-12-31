<?php
/**
 * Improves published articles of Turnau with data from Search Console. Needs Turnau 0.6.0.
 */

defined( 'ABSPATH' ) || exit;

const WPMC_TURNAU_REFRESH_HOOK   = 'wpmc_turnau_refresh';
const WPMC_TURNAU_REFRESH_OPTION = 'wpmc_turnau_refresh';

/** After this time, work that does not hold the lock of Turnau has died, or never began. */
const WPMC_TURNAU_REFRESH_START = 5 * MINUTE_IN_SECONDS;

add_action( 'rest_api_init', 'wpmc_register_turnau_refresh_routes' );
add_action( WPMC_TURNAU_REFRESH_HOOK, 'wpmc_turnau_refresh_now' );

function wpmc_register_turnau_refresh_routes() {
	$id = array(
		'type'     => 'integer',
		'minimum'  => 1,
		'required' => true,
	);
	wpmc_add_route( 'GET', '/turnau/refresh', 'wpmc_turnau_refresh' );
	wpmc_add_route( 'POST', '/turnau/refresh-read', 'wpmc_turnau_refresh_read' );
	wpmc_add_route( 'POST', '/turnau/refresh-prepare', 'wpmc_turnau_refresh_prepare', array( 'id' => $id ) );
	wpmc_add_route( 'GET', '/turnau/refresh-text', 'wpmc_turnau_refresh_text', array( 'id' => $id ) );
	$decision = array(
		'id'   => $id,
		'time' => array( 'description' => 'The time of the text that was reviewed.' ) + $id,
	);
	wpmc_add_route( 'POST', '/turnau/refresh-publish', 'wpmc_turnau_refresh_publish', $decision );
	wpmc_add_route( 'POST', '/turnau/refresh-discard', 'wpmc_turnau_refresh_discard', $decision );
}

function wpmc_with_turnau_refresh( callable $work ) {
	return wpmc_with_turnau(
		static function () use ( $work ) {
			return class_exists( 'Turnau\Refresh' ) ? $work() : wpmc_turnau_refresh_refuse( 'This needs Turnau 0.6.0 or newer. Update it first.' );
		}
	);
}

function wpmc_turnau_refresh_refuse( $message ) {
	return new WP_Error( 'wpmc_turnau_refresh', $message, array( 'status' => 409 ) );
}

/** The articles worth improving, and those with a new text that waits for a decision. */
function wpmc_turnau_refresh() {
	return wpmc_with_turnau_refresh(
		static function () {
			$connected  = Turnau\Search_Console::connected();
			$candidates = $connected ? Turnau\Search_Data::candidates() : array();
			$terms      = Turnau\Search_Data::terms( array_map( 'intval', array_column( $candidates, 'post_id' ) ) );
			$read       = (int) get_option( Turnau\Search_Data::OPTION, 0 );
			return array(
				'connected'  => $connected,
				'readAt'     => $read ? gmdate( 'c', $read ) : null,
				'task'       => wpmc_turnau_refresh_task(),
				'waiting'    => array_values( array_filter( array_map( 'wpmc_article', array_map( 'intval', array_column( Turnau\Refresh::all_waiting(), 'post_id' ) ) ) ) ),
				'candidates' => array_map(
					static function ( $row ) use ( $terms ) {
						$id = (int) $row['post_id'];
						return array(
							'article'  => wpmc_article( $id ),
							'reason'   => $row['reason'],
							'google'   => array(
								'clicks'      => (int) $row['clicks'],
								'impressions' => (int) $row['impressions'],
								'position'    => (float) $row['position'],
							),
							'searches' => array_column( array_slice( $terms[ $id ] ?? array(), 0, 5 ), 'term' ),
						);
					},
					$candidates
				),
			);
		}
	);
}

/** The last work in the background, or null. */
function wpmc_turnau_refresh_task() {
	$task = get_option( WPMC_TURNAU_REFRESH_OPTION );
	if ( ! is_array( $task ) ) {
		return null;
	}
	if ( $task['running'] && time() - $task['time'] > WPMC_TURNAU_REFRESH_START && ! Turnau\Lock::held() ) {
		$task['running'] = false;
		$task['error']   = 'The work stopped before it was done. Check that WP-Cron works on this site, then try again.';
	}
	return $task;
}

function wpmc_turnau_refresh_save( $id, $running, $error = '' ) {
	$task = array(
		'id'      => $id,
		'time'    => time(),
		'running' => $running,
		'error'   => $error,
	);
	update_option( WPMC_TURNAU_REFRESH_OPTION, $task, false );
}

/** Works in the background, because Google and the AI can take minutes. ID 0 reads Search Console. */
function wpmc_turnau_refresh_start( $id ) {
	$last = wpmc_turnau_refresh_task();
	if ( Turnau\Lock::held() || ( $last && $last['running'] ) ) {
		return wpmc_turnau_refresh_refuse( 'Turnau is busy with something else. Try again when it is done.' );
	}
	// Work that never began would block the same one now.
	wp_unschedule_hook( WPMC_TURNAU_REFRESH_HOOK );
	$scheduled = wp_schedule_single_event( time(), WPMC_TURNAU_REFRESH_HOOK, array( $id ), true );
	if ( is_wp_error( $scheduled ) ) {
		return $scheduled;
	}
	wpmc_turnau_refresh_save( $id, true );
	spawn_cron();
	return array( 'started' => true );
}

function wpmc_turnau_refresh_now( $id ) {
	$id = (int) $id;
	wpmc_turnau_refresh_save( $id, true );
	$error = wpmc_with_turnau_refresh(
		static function () use ( $id ) {
			if ( $id ) {
				$result = Turnau\Refresh::run( $id );
				return $result['ok'] ? '' : $result['message'];
			}
			$error = 'Turnau is busy with something else. Try again in a few minutes.';
			Turnau\Queue::exclusive(
				static function () use ( &$error ) {
					$error = Turnau\Search_Data::read();
				}
			);
			return $error;
		}
	);
	wpmc_turnau_refresh_save( $id, false, is_wp_error( $error ) ? $error->get_error_message() : $error );
}

function wpmc_turnau_refresh_read() {
	return wpmc_with_turnau_refresh(
		static function () {
			return Turnau\Search_Console::connected() ? wpmc_turnau_refresh_start( 0 ) : wpmc_turnau_refresh_refuse( 'Search Console is not connected in the Turnau settings.' );
		}
	);
}

function wpmc_turnau_refresh_prepare( WP_REST_Request $request ) {
	return wpmc_with_turnau_refresh(
		static function () use ( $request ) {
			$problem = wpmc_turnau_problem();
			if ( '' !== $problem ) {
				return wpmc_turnau_refresh_refuse( 'Turnau: ' . $problem );
			}
			if ( Turnau\Refresh::waiting( $request['id'] ) ) {
				return wpmc_turnau_refresh_refuse( 'A new text of this article waits for your review already.' );
			}
			return wpmc_turnau_refresh_start( $request['id'] );
		}
	);
}

/** The new text next to the present one, line by line. */
function wpmc_turnau_refresh_text( WP_REST_Request $request ) {
	return wpmc_with_turnau_refresh(
		static function () use ( $request ) {
			$post     = get_post( $request['id'] );
			$proposal = $post ? Turnau\Refresh::waiting( $post->ID ) : null;
			if ( ! $proposal ) {
				return wpmc_turnau_refresh_refuse( 'There is no new text for this article any more.' );
			}
			return array(
				'time'      => (int) $proposal['time'],
				'note'      => (string) $proposal['note'],
				'lostLinks' => Turnau\Refresh::lost_links( $post->post_content, $proposal['content'] ),
				'lines'     => wpmc_compare_lines( Turnau\Refresh::plain( $post->post_content ), Turnau\Refresh::plain( $proposal['content'] ) ),
			);
		}
	);
}

function wpmc_compare_lines( $old, $new ) {
	if ( ! class_exists( 'Text_Diff', false ) ) {
		require_once ABSPATH . WPINC . '/wp-diff.php';
	}
	$lines = array();
	$add   = static function ( $change, $texts ) use ( &$lines ) {
		foreach ( $texts ? $texts : array() as $text ) {
			$lines[] = array(
				'change' => $change,
				'text'   => $text,
			);
		}
	};
	$diff  = new Text_Diff( explode( "\n", $old ), explode( "\n", $new ) );
	foreach ( $diff->getDiff() as $part ) {
		if ( $part instanceof Text_Diff_Op_copy ) {
			$add( 'same', $part->orig );
		} else {
			$add( 'removed', $part->orig );
			$add( 'added', $part->final );
		}
	}
	return $lines;
}

/** Only for the text that was reviewed: another one may have been prepared since. */
function wpmc_with_reviewed_text( WP_REST_Request $request, callable $work ) {
	return wpmc_with_turnau_refresh(
		static function () use ( $request, $work ) {
			$proposal = Turnau\Refresh::waiting( $request['id'] );
			if ( ! $proposal || (int) $proposal['time'] !== $request['time'] ) {
				return wpmc_turnau_refresh_refuse( 'This text is not the newest one any more. Review it again.' );
			}
			return $work( $request['id'] );
		}
	);
}

function wpmc_turnau_refresh_publish( WP_REST_Request $request ) {
	return wpmc_with_reviewed_text(
		$request,
		static function ( $id ) {
			$error = Turnau\Refresh::publish( $id );
			return '' === $error ? array( 'published' => true ) : wpmc_turnau_refresh_refuse( $error );
		}
	);
}

function wpmc_turnau_refresh_discard( WP_REST_Request $request ) {
	return wpmc_with_reviewed_text(
		$request,
		static function ( $id ) {
			Turnau\Refresh::close( $id );
			return array( 'discarded' => true );
		}
	);
}
