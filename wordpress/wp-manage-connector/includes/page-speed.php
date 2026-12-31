<?php
/**
 * Measures how quickly a page loads with Google PageSpeed Insights, through Site Kit by Google.
 */

defined( 'ABSPATH' ) || exit;

add_action( 'rest_api_init', 'wpmc_register_page_speed_route' );

function wpmc_register_page_speed_route() {
	register_rest_route(
		WPMC_NAMESPACE,
		'/page-speed',
		array(
			'methods'             => 'GET',
			'callback'            => 'wpmc_page_speed',
			'permission_callback' => 'wpmc_can_manage_options',
			'args'                => array(
				'url' => array(
					'type'     => 'string',
					'format'   => 'uri',
					'required' => true,
				),
			),
		)
	);
}

/** Takes up to a minute: Google opens the page in a real browser. */
function wpmc_page_speed( WP_REST_Request $request ) {
	$url = $request['url'];
	if ( wp_parse_url( $url, PHP_URL_HOST ) !== wp_parse_url( home_url(), PHP_URL_HOST ) ) {
		return new WP_Error( 'wpmc_other_site', 'This page does not belong to this site.', array( 'status' => 400 ) );
	}
	return wpmc_with_site_kit(
		static function ( $module ) use ( $url ) {
			$service = new Google\Site_Kit_Dependencies\Google\Service\PagespeedInsights( $module->get_client() );
			$answer  = $service->pagespeedapi->runpagespeed(
				$url,
				array(
					'strategy' => 'mobile',
					'category' => array( 'PERFORMANCE' ),
					'locale'   => 'en',
				)
			);
			return wpmc_read_page_speed( json_decode( wp_json_encode( $answer->toSimpleObject() ), true ) );
		},
		'pagespeed-insights'
	);
}

/** The parts of the answer that the dashboard shows. */
function wpmc_read_page_speed( $answer ) {
	$result = isset( $answer['lighthouseResult'] ) ? $answer['lighthouseResult'] : array();
	if ( ! isset( $result['categories']['performance']['score'], $result['audits'] ) ) {
		throw new RuntimeException( 'Google could not measure this page.' );
	}
	$audits = $result['audits'];
	$value  = static function ( $id ) use ( $audits ) {
		return isset( $audits[ $id ]['numericValue'] ) ? (float) $audits[ $id ]['numericValue'] : null;
	};
	$advice = array();
	foreach ( $audits as $audit ) {
		$savings = isset( $audit['metricSavings'] ) ? (array) $audit['metricSavings'] : array();
		// The layout shift is not a time.
		unset( $savings['CLS'] );
		$savings[] = isset( $audit['details']['overallSavingsMs'] ) ? $audit['details']['overallSavingsMs'] : 0;
		$saved     = max( array_map( 'floatval', $savings ) );
		if ( $saved > 0 && isset( $audit['score'] ) && $audit['score'] < 0.9 ) {
			$advice[] = array(
				'title'   => wpmc_plain_text( $audit['title'] ),
				'detail'  => isset( $audit['displayValue'] ) ? wpmc_plain_text( $audit['displayValue'] ) : '',
				'savedMs' => $saved,
			);
		}
	}
	usort( $advice, static fn( $a, $b ) => $b['savedMs'] <=> $a['savedMs'] );
	return array(
		'score'          => (int) round( $result['categories']['performance']['score'] * 100 ),
		'largestPaintMs' => $value( 'largest-contentful-paint' ),
		'blockedMs'      => $value( 'total-blocking-time' ),
		'layoutShift'    => $value( 'cumulative-layout-shift' ),
		'advice'         => array_slice( $advice, 0, 5 ),
	);
}
