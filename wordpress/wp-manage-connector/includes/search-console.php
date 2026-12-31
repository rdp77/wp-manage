<?php
/**
 * Reads Google Search Console through Site Kit by Google.
 */

defined( 'ABSPATH' ) || exit;

add_action( 'rest_api_init', 'wpmc_register_search_console_routes' );

function wpmc_register_search_console_routes() {
	$date_arg = array(
		'type'     => 'string',
		'pattern'  => '^\\d{4}-\\d{2}-\\d{2}$',
		'required' => true,
	);

	register_rest_route(
		WPMC_NAMESPACE,
		'/search-console',
		array(
			'methods'             => 'GET',
			'callback'            => 'wpmc_search_console',
			'permission_callback' => 'wpmc_can_manage_options',
			'args'                => array(
				'startDate'  => $date_arg,
				'endDate'    => $date_arg,
				'dimensions' => array(
					'type'    => 'array',
					'items'   => array(
						'type' => 'string',
						'enum' => array( 'date', 'query', 'page', 'country', 'device' ),
					),
					'default' => array(),
				),
				'limit'      => array(
					'type'    => 'integer',
					'minimum' => 1,
					'maximum' => 1000,
					'default' => 100,
				),
			),
		)
	);
}

/**
 * Runs $work with a module of Site Kit, for the Google account
 * the current user connected there. Turns everything that goes wrong into a WP_Error.
 *
 * Site Kit's own REST route fails here: it picks the user on init, before
 * WordPress has checked the application password. So build its objects now.
 */
function wpmc_with_site_kit( callable $work, $module = 'search-console' ) {
	if ( ! defined( 'GOOGLESITEKIT_PLUGIN_MAIN_FILE' ) ) {
		return new WP_Error( 'wpmc_no_site_kit', 'Site Kit by Google is not active on this site.', array( 'status' => 409 ) );
	}
	try {
		$context        = new Google\Site_Kit\Context( GOOGLESITEKIT_PLUGIN_MAIN_FILE );
		$options        = new Google\Site_Kit\Core\Storage\Options( $context );
		$user_options   = new Google\Site_Kit\Core\Storage\User_Options( $context, get_current_user_id() );
		$authentication = new Google\Site_Kit\Core\Authentication\Authentication( $context, $options, $user_options );
		if ( ! $authentication->is_authenticated() ) {
			return new WP_Error( 'wpmc_site_kit_disconnected', 'This WordPress user has not connected a Google account in Site Kit.', array( 'status' => 409 ) );
		}
		$modules = new Google\Site_Kit\Core\Modules\Modules( $context, $options, $user_options, $authentication );
		return $work( $modules->get_module( $module ) );
	} catch ( Throwable $error ) {
		// These are internal classes of Site Kit, so an update may change them.
		// Errors of Google itself come as JSON.
		$answer  = json_decode( $error->getMessage(), true );
		$message = isset( $answer['error']['message'] ) ? $answer['error']['message'] : $error->getMessage();
		return new WP_Error( 'wpmc_site_kit_failed', 'Site Kit: ' . wpmc_plain_text( $message ), array( 'status' => 500 ) );
	}
}

function wpmc_search_console( WP_REST_Request $request ) {
	return wpmc_with_site_kit(
		static function ( $module ) use ( $request ) {
			$rows = $module->get_data(
				'searchanalytics',
				array(
					'startDate'  => $request['startDate'],
					'endDate'    => $request['endDate'],
					'dimensions' => $request['dimensions'],
					'limit'      => $request['limit'],
				)
			);
			if ( is_wp_error( $rows ) ) {
				return new WP_Error( 'wpmc_site_kit_failed', 'Site Kit: ' . wp_strip_all_tags( $rows->get_error_message() ), array( 'status' => 502 ) );
			}
			return array( 'rows' => $rows ? $rows : array() );
		}
	);
}
