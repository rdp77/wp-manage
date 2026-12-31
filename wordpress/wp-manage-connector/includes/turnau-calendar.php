<?php
/**
 * Shows which articles go live in a month, and which publishing times of Turnau are free.
 */

defined( 'ABSPATH' ) || exit;

add_action( 'rest_api_init', 'wpmc_register_turnau_calendar_route' );

function wpmc_register_turnau_calendar_route() {
	register_rest_route(
		WPMC_NAMESPACE,
		'/turnau/calendar',
		array(
			'methods'             => 'GET',
			'callback'            => 'wpmc_turnau_calendar',
			'permission_callback' => 'wpmc_can_manage_options',
			'args'                => array(
				'month' => array(
					'type'        => 'string',
					'pattern'     => '^(20[0-9]{2}-(0[1-9]|1[0-2]))?$',
					'default'     => '',
					'description' => 'Such as 2027-01. Empty means this month.',
				),
			),
		)
	);
}

function wpmc_turnau_calendar( WP_REST_Request $request ) {
	return wpmc_with_turnau(
		static function () use ( $request ) {
			$now   = current_datetime();
			$month = '' !== $request['month'] ? $request['month'] : $now->format( 'Y-m' );
			$first = new DateTimeImmutable( $month . '-01', wp_timezone() );
			$days  = array();
			for ( $i = 0; $i < (int) $first->format( 't' ); $i++ ) {
				$days[] = wpmc_turnau_day( $first->modify( "+{$i} days" ), $now );
			}
			return array(
				'month'    => $month,
				'today'    => $now->format( 'Y-m-d' ),
				'timeZone' => wp_timezone_string(),
				'days'     => $days,
			);
		}
	);
}

function wpmc_turnau_day( DateTimeImmutable $day, DateTimeImmutable $now ) {
	// Turnau returns at most 200 posts per call, which is too few for a whole month.
	$posts    = Turnau\Posts::between( $day->format( 'Y-m-d 00:00:00' ), $day->modify( '+1 day' )->format( 'Y-m-d 00:00:00' ) );
	$articles = array_map(
		static function ( $post ) {
			return array(
				'id'      => (int) $post->ID,
				'time'    => substr( $post->post_date, 11, 5 ),
				'title'   => wpmc_plain_text( $post->post_title ),
				'live'    => 'publish' === $post->post_status,
				'editUrl' => admin_url( "post.php?post={$post->ID}&action=edit" ),
			);
		},
		$posts
	);
	return array(
		'date'     => $day->format( 'Y-m-d' ),
		'articles' => $articles,
		'free'     => wpmc_turnau_free_times( $day, $now, array_column( $articles, 'time' ) ),
	);
}

/** The times at which Turnau can still schedule an article on this day. */
function wpmc_turnau_free_times( DateTimeImmutable $day, DateTimeImmutable $now, array $taken ) {
	$date  = $day->format( 'Y-m-d' );
	$today = $now->format( 'Y-m-d' );
	if ( $date < $today || 'schedule' !== Turnau\Settings::get( 'mode' ) || ! in_array( (int) $day->format( 'N' ), Turnau\Settings::get( 'days' ), true ) ) {
		return array();
	}
	return Turnau\Schedule::free_times(
		Turnau\Settings::get( 'times' ),
		$taken,
		(int) Turnau\Settings::get( 'schedule_max' ),
		$date === $today ? $now->format( 'H:i' ) : ''
	);
}
