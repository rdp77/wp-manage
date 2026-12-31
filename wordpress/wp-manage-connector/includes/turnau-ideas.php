<?php
/**
 * Lets Turnau suggest keywords in the background, because the AI can take minutes.
 */

defined( 'ABSPATH' ) || exit;

const WPMC_TURNAU_IDEAS_HOOK   = 'wpmc_turnau_ideas';
const WPMC_TURNAU_IDEAS_OPTION = 'wpmc_turnau_ideas';

/** Longer than the longest AI timeout of Turnau, which is 10 minutes. */
const WPMC_TURNAU_IDEAS_LIMIT = 15 * MINUTE_IN_SECONDS;

add_action( 'rest_api_init', 'wpmc_register_turnau_ideas_route' );
add_action( WPMC_TURNAU_IDEAS_HOOK, 'wpmc_turnau_find_ideas', 10, 2 );

function wpmc_register_turnau_ideas_route() {
	register_rest_route(
		WPMC_NAMESPACE,
		'/turnau/ideas',
		array(
			'methods'             => 'POST',
			'callback'            => 'wpmc_turnau_start_ideas',
			'permission_callback' => 'wpmc_can_manage_options',
			'args'                => array(
				'topic' => array(
					'type'              => 'string',
					'maxLength'         => 200,
					'default'           => '',
					'sanitize_callback' => 'sanitize_text_field',
				),
				'count' => array(
					'type'    => 'integer',
					'minimum' => 5,
					'maximum' => 50,
					'default' => 15,
				),
			),
		)
	);
}

function wpmc_turnau_start_ideas( WP_REST_Request $request ) {
	return wpmc_with_turnau(
		static function () use ( $request ) {
			$problem = wpmc_turnau_problem();
			if ( '' !== $problem ) {
				return new WP_Error( 'wpmc_turnau_blocked', 'Turnau: ' . $problem, array( 'status' => 409 ) );
			}
			$last = wpmc_turnau_ideas();
			if ( $last && $last['running'] ) {
				return new WP_Error( 'wpmc_turnau_busy', 'Turnau is already looking for keywords. Wait until it is done.', array( 'status' => 409 ) );
			}
			// A search that never began would block the same one now.
			wp_unschedule_hook( WPMC_TURNAU_IDEAS_HOOK );
			$scheduled = wp_schedule_single_event( time(), WPMC_TURNAU_IDEAS_HOOK, array( $request['topic'], $request['count'] ), true );
			if ( is_wp_error( $scheduled ) ) {
				return $scheduled;
			}
			wpmc_turnau_save_ideas( $request['topic'], array( 'running' => true ) );
			spawn_cron();
			return array( 'started' => true );
		}
	);
}

function wpmc_turnau_find_ideas( $topic, $count ) {
	wpmc_turnau_save_ideas( $topic, array( 'running' => true ) );
	$ideas = wpmc_with_turnau(
		static function () use ( $topic, $count ) {
			return Turnau\Research::ideas( $topic, $count );
		}
	);
	if ( is_wp_error( $ideas ) ) {
		$result = array( 'error' => $ideas->get_error_message() );
	} elseif ( ! $ideas ) {
		$result = array( 'error' => 'The AI returned no keywords. Try a different topic.' );
	} else {
		$result = array( 'ideas' => $ideas );
	}
	wpmc_turnau_save_ideas( $topic, $result );
}

function wpmc_turnau_save_ideas( $topic, array $result ) {
	$defaults = array(
		'topic'   => $topic,
		'time'    => time(),
		'running' => false,
		'error'   => '',
		'ideas'   => array(),
	);
	update_option( WPMC_TURNAU_IDEAS_OPTION, $result + $defaults, false );
}

/** The last search for keywords, or null. */
function wpmc_turnau_ideas() {
	$last = get_option( WPMC_TURNAU_IDEAS_OPTION );
	if ( ! is_array( $last ) ) {
		return null;
	}
	if ( $last['running'] && time() - $last['time'] > WPMC_TURNAU_IDEAS_LIMIT ) {
		$last['running'] = false;
		$last['error']   = 'The search stopped before it was done. Check that WP-Cron works on this site, then try again.';
	}
	// Keywords may have been added since the search.
	$known         = $last['ideas'] ? array_flip( Turnau\Keywords::all() ) : array();
	$last['ideas'] = array_map(
		static function ( $idea ) use ( $known ) {
			return array(
				'keyword' => $idea['keyword'],
				'angle'   => $idea['angle'],
				'score'   => $idea['score'],
				'reason'  => $idea['reason'],
				'good'    => $idea['good'],
				'exists'  => isset( $known[ $idea['keyword'] ] ) ? 'Already in your keyword list.' : $idea['exists'],
			);
		},
		$last['ideas']
	);
	return $last;
}
