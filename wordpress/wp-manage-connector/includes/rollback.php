<?php
/**
 * Keeps the version of a plugin that an update replaces, and puts it back on request.
 */

defined( 'ABSPATH' ) || exit;

const WPMC_FOLDER_OPTION = 'wpmc_previous_folder';
const WPMC_KEEP_PREVIOUS = 30 * DAY_IN_SECONDS;

add_action( 'rest_api_init', 'wpmc_register_rollback_routes' );

function wpmc_register_rollback_routes() {
	$route = array(
		'methods'             => 'POST',
		'permission_callback' => static function () {
			return current_user_can( 'update_plugins' );
		},
		'args'                => array(
			'plugin' => array(
				'type'     => 'string',
				'required' => true,
			),
		),
	);
	register_rest_route( WPMC_NAMESPACE, '/prepare-rollback', array( 'callback' => 'wpmc_prepare_rollback' ) + $route );
	register_rest_route( WPMC_NAMESPACE, '/restore-plugin', array( 'callback' => 'wpmc_restore_plugin' ) + $route );
}

/** Copies a plugin before its update. Returns a key that restores it without a login. */
function wpmc_prepare_rollback( WP_REST_Request $request ) {
	wpmc_load_admin_files();

	$file   = $request['plugin'];
	$plugin = wpmc_find_plugin( $file );
	if ( is_wp_error( $plugin ) ) {
		return $plugin;
	}
	$ready = wpmc_check_filesystem();
	if ( is_wp_error( $ready ) ) {
		return $ready;
	}

	$versions = wpmc_remove_old_copies( wpmc_previous_versions() );
	$path     = wpmc_previous_folder() . '/' . wpmc_plugin_path( $file );
	$copied   = wpmc_copy_plugin( $file, WP_CONTENT_DIR . '/' . $path );
	if ( is_wp_error( $copied ) ) {
		unset( $versions[ $file ] );
		update_site_option( WPMC_PREVIOUS_OPTION, $versions );
		return $copied;
	}
	$versions[ $file ] = array(
		'version' => $plugin['Version'],
		'path'    => $path,
		'saved'   => time(),
	);
	update_site_option( WPMC_PREVIOUS_OPTION, $versions );
	return array( 'key' => wpmc_start_recovery( $file ) );
}

function wpmc_copy_plugin( $file, $target ) {
	global $wp_filesystem;
	$source = WP_PLUGIN_DIR . '/' . wpmc_plugin_path( $file );
	wpmc_delete_tree( $target );
	if ( is_file( $source ) ) {
		$copied = $wp_filesystem->copy( $source, $target );
	} else {
		$copied = wp_mkdir_p( $target ) && true === copy_dir( $source, $target );
	}
	if ( $copied ) {
		return true;
	}
	wpmc_delete_tree( $target );
	return new WP_Error( 'wpmc_copy_failed', 'The present version could not be copied, so nothing was updated. The disk of the site may be full.', array( 'status' => 500 ) );
}

/** A folder that visitors cannot guess or open: old versions can have known holes. */
function wpmc_previous_folder() {
	$folder = get_site_option( WPMC_FOLDER_OPTION );
	if ( ! $folder ) {
		$folder = 'wpmc-previous-' . strtolower( wp_generate_password( 20, false ) );
		update_site_option( WPMC_FOLDER_OPTION, $folder );
	}
	$path = WP_CONTENT_DIR . '/' . $folder;
	wp_mkdir_p( $path );
	// phpcs:disable WordPress.WP.AlternativeFunctions.file_system_operations_file_put_contents
	file_put_contents( $path . '/.htaccess', "<IfModule mod_authz_core.c>\nRequire all denied\n</IfModule>\n<IfModule !mod_authz_core.c>\nDeny from all\n</IfModule>\n" );
	file_put_contents( $path . '/index.php', "<?php\n" );
	// phpcs:enable
	return $folder;
}

function wpmc_remove_old_copies( $versions ) {
	foreach ( $versions as $file => $version ) {
		if ( time() - $version['saved'] > WPMC_KEEP_PREVIOUS ) {
			wpmc_delete_tree( WP_CONTENT_DIR . '/' . $version['path'] );
			unset( $versions[ $file ] );
		}
	}
	return $versions;
}

/** Null when the site does not let this plugin add a must-use plugin. */
function wpmc_start_recovery( $file ) {
	$code = "<?php\n// Temporary file of WP Manage Connector. It removes itself within an hour after an update.\n"
		. "\$wpmc_recovery = WP_PLUGIN_DIR . '/wp-manage-connector/includes/recovery.php';\n"
		. "if ( is_file( \$wpmc_recovery ) ) {\n\trequire_once \$wpmc_recovery;\n\twpmc_handle_recovery();\n} else {\n\t@unlink( __FILE__ );\n}\n";
	wp_mkdir_p( WPMU_PLUGIN_DIR );
	// phpcs:ignore WordPress.WP.AlternativeFunctions.file_system_operations_file_put_contents, WordPress.PHP.NoSilencedErrors.Discouraged
	if ( ! @file_put_contents( wpmc_recovery_loader(), $code ) ) {
		return null;
	}
	$key = wp_generate_password( 64, false );
	update_site_option(
		WPMC_RECOVERY_OPTION,
		array(
			'hash'    => hash( 'sha256', $key ),
			'plugin'  => $file,
			'expires' => time() + 30 * MINUTE_IN_SECONDS,
		)
	);
	return $key;
}

function wpmc_restore_plugin( WP_REST_Request $request ) {
	wpmc_load_admin_files();
	$ready = wpmc_check_filesystem();
	if ( is_wp_error( $ready ) ) {
		return $ready;
	}
	$version = wpmc_restore_previous( $request['plugin'] );
	return is_wp_error( $version ) ? $version : array( 'version' => $version );
}

/** The version that can be put back, or null. */
function wpmc_previous_version( $file ) {
	$versions = wpmc_previous_versions();
	return isset( $versions[ $file ] ) && file_exists( WP_CONTENT_DIR . '/' . $versions[ $file ]['path'] ) ? $versions[ $file ]['version'] : null;
}
