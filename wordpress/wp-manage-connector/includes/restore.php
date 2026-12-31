<?php
/**
 * Starts the restore of a backup. The rest is done by restore/agent.php, which works without
 * WordPress because WordPress itself is being replaced.
 */

defined( 'ABSPATH' ) || exit;

add_action( 'rest_api_init', 'wpmc_register_restore_route' );

function wpmc_register_restore_route() {
	register_rest_route(
		WPMC_NAMESPACE,
		'/backup/restore',
		array(
			'methods'             => 'POST',
			'callback'            => 'wpmc_start_restore',
			'permission_callback' => 'wpmc_can_backup',
			'args'                => array(
				'prefix' => array(
					'type'     => 'string',
					'required' => true,
				),
			),
		)
	);
	register_rest_route(
		WPMC_NAMESPACE,
		'/keep-core',
		array(
			'methods'             => 'POST',
			'callback'            => 'wpmc_keep_core',
			'permission_callback' => 'wpmc_can_backup',
		)
	);
}

function wpmc_start_restore( WP_REST_Request $request ) {
	global $wpdb;
	wpmc_load_admin_files();
	$problem = wpmc_backup_problem();
	if ( ! $problem && $wpdb->prefix !== $request['prefix'] ) {
		$problem = sprintf( 'The table prefix of this site is "%1$s", and that of the backup is "%2$s". Set $table_prefix to "%2$s" in wp-config.php first.', $wpdb->prefix, $request['prefix'] );
	}
	return $problem ? new WP_Error( 'wpmc_backup_unsupported', $problem, array( 'status' => 409 ) ) : wpmc_place_agent();
}

/**
 * Lets restore/agent.php keep a copy of WordPress itself, before an update of it. Afterwards
 * the agent can put the copy back even when the new WordPress does not load.
 */
function wpmc_keep_core() {
	wpmc_load_admin_files();
	$problem = wpmc_agent_problem();
	return $problem ? new WP_Error( 'wpmc_backup_unsupported', $problem, array( 'status' => 409 ) ) : wpmc_place_agent( wpmc_core_files() );
}

/** The files that an update of WordPress replaces, as paths below its folder. */
function wpmc_core_files() {
	$files = array();
	foreach ( scandir( ABSPATH ) as $name ) {
		if ( is_file( ABSPATH . $name ) && 'wp-config.php' !== $name && preg_match( '/^(index|xmlrpc|wp-[a-z-]+)\.php$|^(license\.txt|readme\.html)$/', $name ) ) {
			$files[] = $name;
		}
	}
	foreach ( array( 'wp-admin', 'wp-includes' ) as $folder ) {
		$found = new RecursiveIteratorIterator( new RecursiveDirectoryIterator( ABSPATH . $folder, FilesystemIterator::SKIP_DOTS ) );
		foreach ( $found as $file ) {
			if ( $file->isFile() ) {
				$files[] = $folder . '/' . str_replace( '\\', '/', $found->getSubPathname() );
			}
		}
	}
	return $files;
}

/** Puts the agent on the site, and returns how to reach it. `$keep` are files it will copy. */
function wpmc_place_agent( $keep = array() ) {
	global $wpdb;
	$ready = wpmc_check_filesystem();
	if ( is_wp_error( $ready ) ) {
		return $ready;
	}
	$cleaned = wpmc_remove_old_restores();
	if ( is_wp_error( $cleaned ) ) {
		return $cleaned;
	}

	$id     = strtolower( wp_generate_password( 24, false ) );
	$key    = wp_generate_password( 64, false );
	$folder = WP_CONTENT_DIR . '/wpmc-restore-' . $id;
	$script = 'wpmc-restore-' . $id . '.php';
	$state  = array(
		'hash'     => hash( 'sha256', $key ),
		'root'     => ABSPATH,
		'folder'   => $folder,
		'script'   => ABSPATH . $script,
		'prefix'   => $wpdb->prefix,
		'others'   => wpmc_other_prefixes( wpmc_all_tables() ),
		'phase'    => 'prepare',
		'database' => array(
			'host'     => $wpdb->parse_db_host( DB_HOST ),
			'user'     => DB_USER,
			'password' => DB_PASSWORD,
			'name'     => DB_NAME,
			'flags'    => defined( 'MYSQL_CLIENT_FLAGS' ) ? MYSQL_CLIENT_FLAGS : 0,
		),
		// The backup can be older than the password that the dashboard uses.
		'login'    => array(
			'user'      => wp_get_current_user()->user_login,
			'passwords' => WP_Application_Passwords::get_user_application_passwords( get_current_user_id() ),
		),
	);
	// phpcs:disable WordPress.WP.AlternativeFunctions
	$made = wp_mkdir_p( $folder )
		&& file_put_contents( $folder . '/.htaccess', "<IfModule mod_authz_core.c>\nRequire all denied\n</IfModule>\n<IfModule !mod_authz_core.c>\nDeny from all\n</IfModule>\n" )
		&& file_put_contents( $folder . '/index.php', "<?php\n" )
		&& file_put_contents( $folder . '/plan.json', wp_json_encode( array( 'put' => $keep, 'remove' => array(), 'tables' => array() ) ) )
		&& file_put_contents( $folder . '/state.php', "<?php exit; ?>\n" . wp_json_encode( $state ) )
		&& copy( dirname( WPMC_FILE ) . '/restore/agent.php', $folder . '/agent.php' )
		&& file_put_contents( ABSPATH . $script, "<?php\n// Temporary file of WP Manage Connector for a restore.\nrequire __DIR__ . '/wp-content/wpmc-restore-$id/agent.php';\n" );
	// phpcs:enable
	if ( ! $made ) {
		wpmc_delete_tree( $folder );
		wpmc_delete_tree( ABSPATH . $script );
		return new WP_Error( 'wpmc_restore_failed', 'The restore could not write its files. The disk of the site may be full.', array( 'status' => 500 ) );
	}
	return array(
		'url'       => site_url( '/' . $script ),
		'key'       => $key,
		// Leaves room for the other fields of the request.
		'maxUpload' => (int) ( wp_max_upload_size() * 0.9 ),
		'keptBytes' => array_sum( array_map( static fn( $path ) => (int) filesize( ABSPATH . $path ), $keep ) ),
		'freeSpace' => function_exists( 'disk_free_space' ) ? @disk_free_space( ABSPATH ) : null, // phpcs:ignore WordPress.PHP.NoSilencedErrors.Discouraged
	);
}

/** Removes what a restore has left that is finished, or never got to the site itself. */
function wpmc_remove_old_restores() {
	global $wpdb;
	foreach ( (array) glob( WP_CONTENT_DIR . '/wpmc-restore-*', GLOB_ONLYDIR ) as $folder ) {
		// phpcs:ignore WordPress.PHP.NoSilencedErrors.Discouraged, WordPress.WP.AlternativeFunctions
		$parts = explode( "\n", (string) @file_get_contents( $folder . '/state.php' ), 2 );
		$state = json_decode( isset( $parts[1] ) ? $parts[1] : '', true );
		if ( isset( $state['phase'] ) && 'swap' === $state['phase'] ) {
			return new WP_Error( 'wpmc_restore_unfinished', 'An earlier restore of this site stopped halfway. WP Manage undoes it every few minutes, so try again later.', array( 'status' => 409 ) );
		}
		wpmc_delete_tree( ABSPATH . basename( $folder ) . '.php' );
		wpmc_delete_tree( $folder );
	}
	// phpcs:ignore WordPress.DB
	foreach ( $wpdb->get_col( "SHOW TABLES LIKE 'wpmc\\_%'" ) as $table ) {
		if ( preg_match( '/^wpmc_(new|old)_\d+$/', $table ) ) {
			$wpdb->query( 'DROP TABLE ' . wpmc_quote_name( $table ) ); // phpcs:ignore WordPress.DB
		}
	}
	return true;
}
