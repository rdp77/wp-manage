<?php
/**
 * Updates this plugin with a package that the dashboard sends, because it is not on wordpress.org.
 */

defined( 'ABSPATH' ) || exit;

add_action( 'rest_api_init', 'wpmc_register_self_update_route' );

function wpmc_register_self_update_route() {
	register_rest_route(
		WPMC_NAMESPACE,
		'/update-connector',
		array(
			'methods'             => 'POST',
			'callback'            => 'wpmc_update_connector',
			// The same right as uploading a plugin in wp-admin.
			'permission_callback' => static function () {
				return current_user_can( 'install_plugins' ) && current_user_can( 'update_plugins' );
			},
			'args'                => array(
				'version' => array(
					'type'     => 'string',
					'required' => true,
				),
				// The zip file, as base64.
				'package' => array(
					'type'     => 'string',
					'required' => true,
				),
			),
		)
	);
}

function wpmc_update_connector( WP_REST_Request $request ) {
	wpmc_load_admin_files();

	$file = plugin_basename( WPMC_FILE );
	if ( 'wp-manage-connector/wp-manage-connector.php' !== $file ) {
		return new WP_Error( 'wpmc_folder', 'The connector is installed in another folder than wp-manage-connector. Delete it in wp-admin and install it again.', array( 'status' => 409 ) );
	}
	$ready = wpmc_check_filesystem();
	if ( is_wp_error( $ready ) ) {
		return $ready;
	}

	$bytes   = base64_decode( $request['package'], true );
	$package = wp_tempnam( 'wp-manage-connector.zip' );
	if ( ! $bytes || ! $package || strlen( $bytes ) !== file_put_contents( $package, $bytes ) ) {
		return new WP_Error( 'wpmc_package', 'The package could not be stored on this site.', array( 'status' => 500 ) );
	}

	// Offered as a normal update, so WordPress puts the old version back when it fails.
	$offer = static function ( $updates ) use ( $file, $package, $request ) {
		$updates                    = is_object( $updates ) ? $updates : new stdClass();
		$updates->response          = isset( $updates->response ) ? (array) $updates->response : array();
		$updates->response[ $file ] = (object) array(
			'slug'        => 'wp-manage-connector',
			'plugin'      => $file,
			'new_version' => $request['version'],
			'package'     => $package,
		);
		return $updates;
	};
	add_filter( 'site_transient_update_plugins', $offer );
	$result = wpmc_run_plugin_update( $file );
	remove_filter( 'site_transient_update_plugins', $offer );
	wp_delete_file( $package );
	return $result;
}
