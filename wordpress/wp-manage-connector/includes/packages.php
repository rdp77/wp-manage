<?php
/**
 * Installs and updates plugins with a package that the dashboard sends, because they are not on wordpress.org.
 */

defined( 'ABSPATH' ) || exit;

add_action( 'rest_api_init', 'wpmc_register_package_routes' );

function wpmc_register_package_routes() {
	$text  = array(
		'type'      => 'string',
		'minLength' => 1,
		'required'  => true,
	);
	$route = array(
		'methods'             => 'POST',
		// The same right as uploading a plugin in wp-admin.
		'permission_callback' => static function () {
			return current_user_can( 'install_plugins' ) && current_user_can( 'update_plugins' );
		},
		'args'                => array(
			'version' => $text,
			// The zip file, as base64.
			'package' => $text,
		),
	);
	register_rest_route( WPMC_NAMESPACE, '/update-connector', array( 'callback' => 'wpmc_update_connector' ) + $route );

	$route['args']['plugin'] = $text;
	register_rest_route( WPMC_NAMESPACE, '/install-package', array( 'callback' => 'wpmc_install_package' ) + $route );
}

function wpmc_update_connector( WP_REST_Request $request ) {
	$file = plugin_basename( WPMC_FILE );
	if ( 'wp-manage-connector/wp-manage-connector.php' !== $file ) {
		return new WP_Error( 'wpmc_folder', 'The connector is installed in another folder than wp-manage-connector. Delete it in wp-admin and install it again.', array( 'status' => 409 ) );
	}
	return wpmc_with_package(
		$request['package'],
		static function ( $package ) use ( $file, $request ) {
			return wpmc_update_from_package( $file, $request['version'], $package );
		}
	);
}

/** Updates the plugin, or installs it when the site does not have it. Does not activate it. */
function wpmc_install_package( WP_REST_Request $request ) {
	return wpmc_with_package(
		$request['package'],
		static function ( $package ) use ( $request ) {
			$file   = $request['plugin'];
			$plugin = wpmc_find_plugin( $file );
			if ( is_wp_error( $plugin ) ) {
				return wpmc_install_new_plugin( $file, $package );
			}
			if ( version_compare( $plugin['Version'], $request['version'], '>=' ) ) {
				return new WP_Error( 'wpmc_no_update', $plugin['Name'] . ' is already up to date.', array( 'status' => 409 ) );
			}
			return wpmc_update_from_package( $file, $request['version'], $package );
		}
	);
}

/** Stores the package for as long as $work needs it. */
function wpmc_with_package( $base64, callable $work ) {
	wpmc_load_admin_files();
	$ready = wpmc_check_filesystem();
	if ( is_wp_error( $ready ) ) {
		return $ready;
	}
	$bytes   = base64_decode( $base64, true );
	$package = wp_tempnam( 'wp-manage-package.zip' );
	if ( ! $bytes || ! $package || strlen( $bytes ) !== file_put_contents( $package, $bytes ) ) {
		return new WP_Error( 'wpmc_package', 'The package could not be stored on this site.', array( 'status' => 500 ) );
	}
	$result = $work( $package );
	wp_delete_file( $package );
	return $result;
}

/** Offered as a normal update, so WordPress puts the old version back when it fails. */
function wpmc_update_from_package( $file, $version, $package ) {
	$offer = static function ( $updates ) use ( $file, $version, $package ) {
		$updates                    = is_object( $updates ) ? $updates : new stdClass();
		$updates->response          = isset( $updates->response ) ? (array) $updates->response : array();
		$updates->response[ $file ] = (object) array(
			'slug'        => dirname( $file ),
			'plugin'      => $file,
			'new_version' => $version,
			'package'     => $package,
		);
		return $updates;
	};
	// A plugin from a "Source code" zip has another folder, such as "turnau-main". Another name would deactivate it.
	$keep_folder = static function ( $source, $remote ) use ( $file ) {
		global $wp_filesystem;
		$target = trailingslashit( $remote ) . dirname( $file );
		if ( is_wp_error( $source ) || untrailingslashit( $source ) === $target ) {
			return $source;
		}
		return $wp_filesystem->move( untrailingslashit( $source ), $target )
			? trailingslashit( $target )
			: new WP_Error( 'wpmc_folder', 'The folder of the new version could not be renamed.' );
	};
	add_filter( 'site_transient_update_plugins', $offer );
	add_filter( 'upgrader_source_selection', $keep_folder, 10, 2 );
	$result = wpmc_run_plugin_update( $file );
	remove_filter( 'upgrader_source_selection', $keep_folder );
	remove_filter( 'site_transient_update_plugins', $offer );
	return $result;
}

function wpmc_install_new_plugin( $file, $package ) {
	ignore_user_abort( true );
	$skin     = new WP_Ajax_Upgrader_Skin();
	$upgrader = new Plugin_Upgrader( $skin );
	$error    = wpmc_upgrade_error( $skin, array( $file => $upgrader->install( $package ) ), $file );
	if ( $error ) {
		return $error;
	}
	wp_clean_plugins_cache( false );
	$plugin = wpmc_find_plugin( $file );
	return is_wp_error( $plugin ) ? $plugin : array( 'version' => $plugin['Version'] );
}
