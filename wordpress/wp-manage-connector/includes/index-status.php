<?php
/**
 * Asks Google whether the pages of this site are indexed, through Site Kit by Google.
 */

defined( 'ABSPATH' ) || exit;

add_action( 'rest_api_init', 'wpmc_register_index_status_routes' );

function wpmc_register_index_status_routes() {
	wpmc_add_route(
		'GET',
		'/index-status',
		'wpmc_index_status',
		array(
			'offset' => array(
				'type'    => 'integer',
				'minimum' => 0,
				'default' => 0,
			),
			'limit'  => array(
				'type'    => 'integer',
				'minimum' => 1,
				'maximum' => 10,
				'default' => 5,
			),
		)
	);
}

/** Inspects some of the pages: the home page first, then the newest content. */
function wpmc_index_status( WP_REST_Request $request ) {
	return wpmc_with_site_kit(
		static function ( $module ) use ( $request ) {
			// The home page is 0 here: it is often no post at all.
			$ids      = array_merge( array( 0 ), wpmc_published_ids() );
			$service  = new Google\Site_Kit_Dependencies\Google\Service\SearchConsole( $module->get_client() );
			$property = $module->get_settings()->get()['propertyID'];
			$pages    = array();
			foreach ( array_slice( $ids, $request['offset'], $request['limit'] ) as $id ) {
				$pages[] = wpmc_inspect_page( $service, $property, $id );
			}
			return array(
				'total' => count( $ids ),
				'pages' => $pages,
			);
		}
	);
}

/** Published content except the front page, newest first. */
function wpmc_published_ids() {
	return get_posts(
		array(
			'post_type'    => array_values( array_diff( get_post_types( array( 'public' => true ) ), array( 'attachment' ) ) ),
			'post_status'  => 'publish',
			'numberposts'  => -1,
			'orderby'      => 'date ID',
			'order'        => 'DESC',
			'fields'       => 'ids',
			'exclude'      => array_filter( array( 'page' === get_option( 'show_on_front' ) ? (int) get_option( 'page_on_front' ) : 0 ) ),
		)
	);
}

function wpmc_inspect_page( $service, $property, $id ) {
	$url     = $id ? get_permalink( $id ) : home_url( '/' );
	$request = new Google\Site_Kit_Dependencies\Google\Service\SearchConsole\InspectUrlIndexRequest();
	$request->setSiteUrl( $property );
	$request->setInspectionUrl( $url );
	$title = $id ? wpmc_plain_text( get_the_title( $id ) ) : get_bloginfo( 'name' );
	try {
		$status = $service->urlInspection_index->inspect( $request )->getInspectionResult()->getIndexStatusResult();
	} catch ( Google\Site_Kit_Dependencies\Google\Service\Exception $error ) {
		// A plugin can point a post to another website. Google refuses it, which must not end the check.
		$is_elsewhere = wp_parse_url( $url, PHP_URL_HOST ) !== wp_parse_url( home_url(), PHP_URL_HOST );
		if ( ! $is_elsewhere || ! in_array( (int) $error->getCode(), array( 400, 403 ), true ) ) {
			throw $error;
		}
		return array(
			// Not the other address: several posts can point to the same one.
			'url'       => home_url( '/?p=' . $id ),
			'title'     => $title,
			'indexed'   => false,
			'reason'    => 'Points to another website',
			'lastCrawl' => null,
		);
	}
	return array(
		'url'       => $url,
		'title'     => $title,
		'indexed'   => 'PASS' === $status->getVerdict(),
		'reason'    => (string) $status->getCoverageState(),
		'lastCrawl' => $status->getLastCrawlTime() ? $status->getLastCrawlTime() : null,
	);
}
