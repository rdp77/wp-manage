<?php
/**
 * Checks and runs updates of WordPress and plugins.
 */

defined( 'ABSPATH' ) || exit;

add_action( 'rest_api_init', 'wpmc_register_update_routes' );

function wpmc_register_update_routes() {
	$plugin_arg = array(
		'plugin' => array(
			'type'     => 'string',
			'required' => true,
		),
	);

	register_rest_route(
		WPMC_NAMESPACE,
		'/status',
		array(
			'methods'             => 'GET',
			'callback'            => 'wpmc_status',
			'permission_callback' => static function () {
				return current_user_can( 'update_plugins' ) && current_user_can( 'update_core' );
			},
			'args'                => array(
				'refresh' => array(
					'type'    => 'boolean',
					'default' => false,
				),
			),
		)
	);

	register_rest_route(
		WPMC_NAMESPACE,
		'/update-core',
		array(
			'methods'             => 'POST',
			'callback'            => 'wpmc_update_core',
			'permission_callback' => static function () {
				return current_user_can( 'update_core' );
			},
		)
	);

	register_rest_route(
		WPMC_NAMESPACE,
		'/upgrade-database',
		array(
			'methods'             => 'POST',
			'callback'            => 'wpmc_upgrade_database',
			'permission_callback' => static function () {
				return current_user_can( 'update_core' );
			},
		)
	);

	register_rest_route(
		WPMC_NAMESPACE,
		'/update-plugin',
		array(
			'methods'             => 'POST',
			'callback'            => 'wpmc_update_plugin',
			'permission_callback' => static function () {
				return current_user_can( 'update_plugins' );
			},
			'args'                => $plugin_arg,
		)
	);

	register_rest_route(
		WPMC_NAMESPACE,
		'/plugin-active',
		array(
			'methods'             => 'POST',
			'callback'            => 'wpmc_set_plugin_active',
			'permission_callback' => static function () {
				return current_user_can( 'activate_plugins' );
			},
			'args'                => $plugin_arg + array(
				'active' => array(
					'type'     => 'boolean',
					'required' => true,
				),
			),
		)
	);

	register_rest_route(
		WPMC_NAMESPACE,
		'/plugin-auto-update',
		array(
			'methods'             => 'POST',
			'callback'            => 'wpmc_set_plugin_auto_update',
			'permission_callback' => static function () {
				return current_user_can( 'update_plugins' );
			},
			'args'                => $plugin_arg + array(
				'enabled' => array(
					'type'     => 'boolean',
					'required' => true,
				),
			),
		)
	);
}

function wpmc_load_admin_files() {
	require_once ABSPATH . 'wp-admin/includes/admin.php';
	require_once ABSPATH . 'wp-admin/includes/class-wp-upgrader.php';
}

function wpmc_status( WP_REST_Request $request ) {
	wpmc_load_admin_files();

	if ( $request['refresh'] || ! get_site_transient( 'update_core' ) || ! get_site_transient( 'update_plugins' ) || ! get_site_transient( 'update_themes' ) ) {
		wp_version_check( array(), true );
		wp_clean_plugins_cache( true );
		wp_update_plugins();
		wp_clean_themes_cache( true );
		wp_update_themes();
	}

	$offer       = wpmc_core_offer();
	$updates     = get_site_transient( 'update_plugins' );
	$available   = isset( $updates->response ) ? $updates->response : array();
	$auto_update = (array) get_site_option( 'auto_update_plugins', array() );
	$plugins     = array();

	foreach ( get_plugins() as $file => $data ) {
		$plugins[] = array(
			'file'       => $file,
			'name'       => html_entity_decode( $data['Name'], ENT_QUOTES, 'UTF-8' ),
			'version'    => $data['Version'],
			'active'     => is_plugin_active( $file ),
			'newVersion' => isset( $available[ $file ] ) ? $available[ $file ]->new_version : null,
			// Premium plugins without a valid licence announce updates they cannot download.
			'canUpdate'  => ! empty( $available[ $file ]->package ),
			'autoUpdate' => in_array( $file, $auto_update, true ),
			'previousVersion' => wpmc_previous_version( $file, $data['Version'] ),
			'self'       => plugin_basename( WPMC_FILE ) === $file,
		);
	}

	return array(
		'core'    => array(
			'version'          => get_bloginfo( 'version' ),
			'newVersion'       => $offer ? $offer->current : null,
			'databaseOutdated' => (int) get_option( 'db_version' ) !== (int) $GLOBALS['wp_db_version'],
		),
		'php'     => PHP_VERSION,
		'plugins' => $plugins,
		'themes'  => wpmc_themes(),
	);
}

function wpmc_core_offer() {
	foreach ( (array) get_core_updates() as $offer ) {
		// The cached offer outlives the update it describes, so compare versions too.
		if ( isset( $offer->response ) && 'upgrade' === $offer->response && version_compare( $offer->current, get_bloginfo( 'version' ), '>' ) ) {
			return $offer;
		}
	}
	return null;
}

/** Returns an error unless WordPress can write its own files without FTP details. */
function wpmc_check_filesystem() {
	if ( ! wp_is_file_mod_allowed( 'wp_manage_connector' ) ) {
		return new WP_Error( 'wpmc_file_mods', 'File changes are disabled on this site (DISALLOW_FILE_MODS).', array( 'status' => 409 ) );
	}
	if ( 'direct' !== get_filesystem_method() || ! WP_Filesystem() ) {
		return new WP_Error( 'wpmc_filesystem', 'WordPress cannot write its own files on this server. Fix the file ownership, or update from the hosting panel.', array( 'status' => 409 ) );
	}
	return true;
}

function wpmc_update_core() {
	wpmc_load_admin_files();

	$ready = wpmc_check_filesystem();
	if ( is_wp_error( $ready ) ) {
		return $ready;
	}

	wp_version_check( array(), true );
	$offer = wpmc_core_offer();
	if ( ! $offer ) {
		return new WP_Error( 'wpmc_no_update', 'WordPress is already up to date.', array( 'status' => 409 ) );
	}

	ignore_user_abort( true );
	$upgrader = new Core_Upgrader( new WP_Ajax_Upgrader_Skin() );
	$result   = $upgrader->upgrade( $offer, array( 'allow_relaxed_file_ownership' => true ) );

	if ( is_wp_error( $result ) ) {
		$result->add_data( array( 'status' => 500 ) );
		return $result;
	}
	return array( 'version' => $result );
}

/** Runs as its own request after a core update, so that the new version's code does the upgrade. */
function wpmc_upgrade_database() {
	require_once ABSPATH . 'wp-admin/includes/upgrade.php';
	ignore_user_abort( true );
	wp_upgrade();
	return array( 'databaseVersion' => (int) get_option( 'db_version' ) );
}

function wpmc_find_plugin( $file ) {
	$plugins = get_plugins();
	if ( ! isset( $plugins[ $file ] ) ) {
		return new WP_Error( 'wpmc_unknown_plugin', 'Plugin not found: ' . $file, array( 'status' => 404 ) );
	}
	return $plugins[ $file ];
}

function wpmc_update_plugin( WP_REST_Request $request ) {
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

	wp_update_plugins();
	$updates = get_site_transient( 'update_plugins' );
	if ( empty( $updates->response[ $file ] ) ) {
		return new WP_Error( 'wpmc_no_update', $plugin['Name'] . ' is already up to date.', array( 'status' => 409 ) );
	}

	return wpmc_run_plugin_update( $file );
}

/** Installs the update that WordPress knows for a plugin, and returns the new version. */
function wpmc_run_plugin_update( $file ) {
	ignore_user_abort( true );
	$skin     = new WP_Ajax_Upgrader_Skin();
	$upgrader = new Plugin_Upgrader( $skin );
	// bulk_upgrade() keeps an active plugin active; upgrade() would deactivate it.
	$error = wpmc_upgrade_error( $skin, $upgrader->bulk_upgrade( array( $file ) ), $file );
	if ( $error ) {
		return $error;
	}

	wp_clean_plugins_cache( false );
	$plugin = wpmc_find_plugin( $file );
	return is_wp_error( $plugin ) ? $plugin : array( 'version' => $plugin['Version'] );
}

/** What went wrong with one item of a bulk upgrade, or null. */
function wpmc_upgrade_error( $skin, $results, $item ) {
	$error = null;
	if ( is_wp_error( $skin->result ) ) {
		$error = $skin->result;
	} elseif ( $skin->get_errors()->has_errors() ) {
		$error = $skin->get_errors();
	} elseif ( ! is_array( $results ) || empty( $results[ $item ] ) ) {
		$error = new WP_Error( 'wpmc_update_failed', 'The update could not be installed.' );
	} elseif ( is_wp_error( $results[ $item ] ) ) {
		$error = $results[ $item ];
	}
	return $error ? new WP_Error( $error->get_error_code(), wp_strip_all_tags( $error->get_error_message() ), array( 'status' => 500 ) ) : null;
}

function wpmc_set_plugin_active( WP_REST_Request $request ) {
	wpmc_load_admin_files();

	$file   = $request['plugin'];
	$plugin = wpmc_find_plugin( $file );
	if ( is_wp_error( $plugin ) ) {
		return $plugin;
	}

	if ( $request['active'] ) {
		if ( ! current_user_can( 'activate_plugin', $file ) ) {
			return new WP_Error( 'wpmc_forbidden', 'You cannot activate this plugin.', array( 'status' => 403 ) );
		}
		$result = activate_plugin( $file );
		if ( is_wp_error( $result ) ) {
			return new WP_Error( $result->get_error_code(), wp_strip_all_tags( $result->get_error_message() ), array( 'status' => 500 ) );
		}
	} else {
		if ( plugin_basename( WPMC_FILE ) === $file ) {
			return new WP_Error( 'wpmc_self', 'The connector cannot deactivate itself.', array( 'status' => 409 ) );
		}
		if ( ! current_user_can( 'deactivate_plugin', $file ) ) {
			return new WP_Error( 'wpmc_forbidden', 'You cannot deactivate this plugin.', array( 'status' => 403 ) );
		}
		deactivate_plugins( $file );
	}
	return array( 'active' => is_plugin_active( $file ) );
}

function wpmc_set_plugin_auto_update( WP_REST_Request $request ) {
	wpmc_load_admin_files();

	$file   = $request['plugin'];
	$plugin = wpmc_find_plugin( $file );
	if ( is_wp_error( $plugin ) ) {
		return $plugin;
	}
	if ( ! wp_is_auto_update_enabled_for_type( 'plugin' ) ) {
		return new WP_Error( 'wpmc_auto_updates_off', 'Automatic plugin updates are disabled on this site.', array( 'status' => 409 ) );
	}

	wpmc_save_auto_update( 'auto_update_plugins', $file, $request['enabled'] );
	return array( 'autoUpdate' => (bool) $request['enabled'] );
}

function wpmc_save_auto_update( $option, $item, $enabled ) {
	$items = array_diff( (array) get_site_option( $option, array() ), array( $item ) );
	if ( $enabled ) {
		$items[] = $item;
	}
	update_site_option( $option, array_values( $items ) );
}
