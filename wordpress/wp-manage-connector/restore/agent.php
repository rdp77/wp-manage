<?php
/**
 * Restores a backup without WordPress. includes/restore.php copies this file into a folder
 * with a random name, together with the state and the hash of a key.
 *
 * Until `swap` the site does not change: files wait in this folder and tables in wpmc_new_*.
 * `swap` moves the old ones aside, `rollback` puts them back, and `commit` deletes them.
 * After `commit` has begun there is no way back, because the old files are going.
 * `keep` copies the present files of the plan, so that `swap` can bring them back later.
 * Every action can be repeated, because a request can be lost after its work is done.
 */

error_reporting( 0 );
ini_set( 'display_errors', '0' );
ignore_user_abort( true );
@set_time_limit( 120 );
mysqli_report( MYSQLI_REPORT_OFF );
header( 'Cache-Control: no-store' );
header( 'X-Robots-Tag: noindex' );

const WPMC_SECONDS = 8;

function wpmc_answer( $data, $status = 200 ) {
	http_response_code( $status );
	header( 'Content-Type: application/json' );
	echo json_encode( $data );
	exit;
}

function wpmc_fail( $message ) {
	wpmc_answer( array( 'error' => $message ), 500 );
}

function wpmc_read_state() {
	$parts = explode( "\n", (string) file_get_contents( __DIR__ . '/state.php' ), 2 );
	$state = json_decode( isset( $parts[1] ) ? $parts[1] : '', true );
	return is_array( $state ) ? $state : wpmc_answer( array( 'error' => 'No restore.' ), 404 );
}

function wpmc_write_state( $state ) {
	$file = __DIR__ . '/state.php';
	if ( ! file_put_contents( $file . '.new', "<?php exit; ?>\n" . json_encode( $state ) ) || ! rename( $file . '.new', $file ) ) {
		wpmc_fail( 'The disk of the site is full.' );
	}
}

// When a connection breaks, PHP goes on while the dashboard sends the same request again. The
// second one waits here until the first is done. The lock ends with the request.
$wpmc_lock = fopen( __DIR__ . '/lock', 'c' );
flock( $wpmc_lock, LOCK_EX );

$wpmc_state = wpmc_read_state();
$wpmc_key   = isset( $_POST['key'] ) && is_string( $_POST['key'] ) ? $_POST['key'] : '';
if ( ! hash_equals( $wpmc_state['hash'], hash( 'sha256', $wpmc_key ) ) ) {
	wpmc_answer( array( 'error' => 'Not allowed.' ), 403 );
}

$wpmc_actions = array( 'put', 'keep', 'hash', 'sql', 'swap', 'rollback', 'commit', 'wake' );
$wpmc_action  = isset( $_POST['action'] ) ? $_POST['action'] : '';
if ( ! in_array( $wpmc_action, $wpmc_actions, true ) ) {
	wpmc_answer( array( 'error' => 'Unknown action.' ), 400 );
}
if ( 'wake' === $wpmc_action ) {
	// In the global scope, as WordPress expects.
	require $wpmc_state['root'] . 'wp-load.php';
	wpmc_wake( $wpmc_state );
}
call_user_func( 'wpmc_do_' . $wpmc_action, $wpmc_state );

function wpmc_cursor() {
	return isset( $_POST['cursor'] ) ? (int) $_POST['cursor'] : 0;
}

/** Files that belong to this site or to the restore itself. */
function wpmc_is_protected( $path ) {
	return (bool) preg_match( '#(^|/)\.\.?(/|$)|\\\\|\0|^/|^wp-config\.php$|^\.maintenance$|^wpmc-restore-|^wp-content/wpmc-|^wp-content/plugins/wp-manage-connector/|^wp-content/mu-plugins/wp-manage-recovery\.php$#', $path );
}

function wpmc_make_folder( $folder ) {
	if ( ! is_dir( $folder ) && ! mkdir( $folder, 0755, true ) && ! is_dir( $folder ) ) {
		wpmc_fail( 'Could not make the folder ' . $folder );
	}
}

/** Stores parts of files. Each part is the length of a JSON header, that header, and bytes. */
function wpmc_do_put( $state ) {
	if ( empty( $_FILES['data'] ) || UPLOAD_ERR_OK !== $_FILES['data']['error'] ) {
		wpmc_fail( 'The upload did not arrive. The limit of this server may be lower than it says.' );
	}
	$data = gzdecode( (string) file_get_contents( $_FILES['data']['tmp_name'] ) );
	if ( false === $data ) {
		wpmc_fail( 'The upload is damaged.' );
	}
	for ( $at = 0; $at < strlen( $data ); ) {
		$length = unpack( 'N', substr( $data, $at, 4 ) )[1];
		$part   = json_decode( substr( $data, $at + 4, $length ), true );
		$bytes  = substr( $data, $at + 4 + $length, $part['length'] );
		$at    += 4 + $length + $part['length'];
		$own    = in_array( $part['path'], array( 'database.sql', 'foreign.sql', 'plan.json' ), true ) && ! empty( $part['own'] );
		if ( ! $own && wpmc_is_protected( $part['path'] ) ) {
			wpmc_fail( 'This file cannot be restored: ' . $part['path'] );
		}
		$file = $state['folder'] . ( $own ? '/' : '/new/' ) . $part['path'];
		wpmc_make_folder( dirname( $file ) );
		$handle = fopen( $file, 'c' );
		if ( ! $handle || 0 !== fseek( $handle, $part['offset'] ) || strlen( $bytes ) !== fwrite( $handle, $bytes ) || ! fclose( $handle ) ) {
			wpmc_fail( 'Could not write ' . $part['path'] . '. The disk of the site may be full.' );
		}
	}
	wpmc_answer( array( 'ok' => true ) );
}

/** The hashes of files on the site, or of those that wait. Null when there is no such file. */
function wpmc_do_hash( $state ) {
	$paths    = json_decode( $_POST['paths'], true );
	$folder   = empty( $_POST['new'] ) ? $state['root'] : $state['folder'] . '/new/';
	$deadline = microtime( true ) + WPMC_SECONDS;
	$hashes   = array();
	foreach ( $paths as $path ) {
		if ( microtime( true ) > $deadline ) {
			break;
		}
		$file     = $folder . $path;
		$hashes[] = ! wpmc_is_protected( $path ) && is_file( $file ) && ! is_link( $file ) ? hash_file( 'sha256', $file ) : null;
	}
	wpmc_answer( array( 'hashes' => $hashes ) );
}

function wpmc_plan( $state ) {
	$plan = json_decode( (string) file_get_contents( $state['folder'] . '/plan.json' ), true );
	if ( ! is_array( $plan ) ) {
		wpmc_fail( 'The plan of this restore is missing.' );
	}
	// Backups of older versions can hold tables of other sites.
	$plan['tables'] = array_values(
		array_filter(
			$plan['tables'],
			static function ( $name ) use ( $state ) {
				return ! wpmc_is_of_other_site( $state, $name );
			}
		)
	);
	return $plan;
}

/** Whether a table belongs to another site in this database, such as "wp_dev_posts" next to "wp_". */
function wpmc_is_of_other_site( $state, $name ) {
	foreach ( $state['others'] ?? array() as $prefix ) {
		if ( 0 === strpos( $name, $prefix ) ) {
			return true;
		}
	}
	return false;
}

function wpmc_connect( $state ) {
	$database                                = $state['database'];
	list( $host, $port, $socket, $is_ipv6 ) = $database['host'];
	$link                                    = mysqli_init();
	if ( ! mysqli_real_connect( $link, $is_ipv6 ? "[$host]" : $host, $database['user'], $database['password'], $database['name'], $port ? (int) $port : null, $socket, $database['flags'] ) ) {
		wpmc_fail( 'No connection to the database.' );
	}
	mysqli_set_charset( $link, 'utf8mb4' );
	wpmc_query( $link, "SET SESSION sql_mode = 'NO_AUTO_VALUE_ON_ZERO', foreign_key_checks = 0, unique_checks = 0" );
	return $link;
}

function wpmc_query( $link, $sql ) {
	$result = mysqli_query( $link, $sql );
	return false === $result ? wpmc_fail( 'Database: ' . mysqli_error( $link ) . ' in ' . substr( $sql, 0, 80 ) ) : $result;
}

function wpmc_name( $name ) {
	return '`' . str_replace( '`', '``', $name ) . '`';
}

function wpmc_tables( $link ) {
	$rows = mysqli_fetch_all( wpmc_query( $link, "SHOW FULL TABLES WHERE Table_type = 'BASE TABLE'" ) );
	return array_column( $rows, 0 );
}

/** Points a statement of the backup to the table that waits. Empty for another site, and null for anything unexpected. */
function wpmc_to_new_table( $state, $statement, $tables ) {
	if ( ! preg_match( '/^(CREATE TABLE|INSERT INTO) `((?:[^`]|``)+)`/', $statement, $match ) ) {
		return null;
	}
	$name = str_replace( '``', '`', $match[2] );
	if ( wpmc_is_of_other_site( $state, $name ) ) {
		return '';
	}
	$index = array_search( $name, $tables, true );
	return false === $index ? null : $match[1] . " `wpmc_new_$index`" . substr( $statement, strlen( $match[0] ) );
}

/** Runs the next statements of the backup. Remembers the place itself, in case an answer is lost. */
function wpmc_do_sql( $state ) {
	$tables   = wpmc_plan( $state )['tables'];
	$link     = wpmc_connect( $state );
	$place    = $state['folder'] . '/sql-place';
	$at       = (int) @file_get_contents( $place );
	$handle   = fopen( $state['folder'] . '/database.sql', 'r' );
	$deadline = microtime( true ) + WPMC_SECONDS;
	fseek( $handle, $at );
	while ( microtime( true ) < $deadline ) {
		$line = fgets( $handle );
		if ( false === $line ) {
			wpmc_answer( array( 'cursor' => null ) );
		}
		$sql = wpmc_to_new_table( $state, rtrim( $line, ";\n" ), $tables );
		if ( null === $sql ) {
			wpmc_fail( 'Unexpected statement in the backup: ' . substr( $line, 0, 60 ) );
		}
		if ( 0 === strpos( $sql, 'CREATE' ) ) {
			// An earlier try can have made it without getting to remember that.
			wpmc_query( $link, 'DROP TABLE IF EXISTS ' . strtok( substr( $sql, 13 ), ' (' ) );
		}
		if ( '' !== $sql ) {
			wpmc_query( $link, $sql );
		}
		$at = ftell( $handle );
		file_put_contents( $place, $at );
	}
	wpmc_answer( array( 'cursor' => $at ) );
}

function wpmc_close_site( $state ) {
	file_put_contents( $state['root'] . '.maintenance', '<?php $upgrading = ' . time() . ';' );
}

function wpmc_open_site( $state ) {
	@unlink( $state['root'] . '.maintenance' );
	clearstatcache();
	if ( function_exists( 'opcache_reset' ) ) {
		@opcache_reset();
	}
}

function wpmc_move( $from, $to ) {
	wpmc_make_folder( dirname( $to ) );
	if ( ! rename( $from, $to ) ) {
		wpmc_fail( 'Could not move ' . $from );
	}
}

/** Calls `$step` for every file of the plan. Answers with the place when the time is up. */
function wpmc_each_file( $state, $step ) {
	$plan     = wpmc_plan( $state );
	$files    = array_merge( $plan['put'], $plan['remove'] );
	$puts     = count( $plan['put'] );
	$deadline = microtime( true ) + WPMC_SECONDS;
	$total    = count( $files );
	for ( $index = wpmc_cursor(); $index < $total; $index++ ) {
		if ( microtime( true ) > $deadline ) {
			wpmc_answer( array( 'cursor' => $index ) );
		}
		$path = $files[ $index ];
		if ( wpmc_is_protected( $path ) ) {
			wpmc_fail( 'This file cannot be restored: ' . $path );
		}
		$step( $state['root'] . $path, $state['folder'] . '/new/' . $path, $state['folder'] . '/old/' . $path, $index < $puts );
	}
}

/** Copies the files of the plan next to the site, before an update replaces them. */
function wpmc_do_keep( $state ) {
	if ( 'prepare' !== $state['phase'] ) {
		wpmc_fail( 'It is too late to keep these files.' );
	}
	wpmc_each_file(
		$state,
		static function ( $file, $new ) {
			if ( is_file( $new ) ) {
				return; // Done by an earlier try.
			}
			wpmc_make_folder( dirname( $new ) );
			// First under another name: a copy that was cut off must not look complete.
			$part = $new . '.wpmc-part';
			if ( ! copy( $file, $part ) || filesize( $part ) !== filesize( $file ) || ! rename( $part, $new ) ) {
				wpmc_fail( 'Could not copy ' . $file . '. The disk of the site may be full.' );
			}
		}
	);
	wpmc_answer( array( 'cursor' => null ) );
}

/** Puts the backup in place: first the files, then all tables at once. */
function wpmc_do_swap( $state ) {
	if ( 'swap' !== $state['phase'] ) {
		$link            = wpmc_connect( $state );
		$tables          = wpmc_plan( $state )['tables'];
		$state['before'] = array();
		// Tables that are not in the backup go too, so the site is as it was then.
		foreach ( $tables ? wpmc_tables( $link ) : array() as $name ) {
			if ( 0 === strpos( $name, $state['prefix'] ) && ! wpmc_is_of_other_site( $state, $name ) && ! preg_match( '/^wpmc_(new|old)_\d+$/', $name ) ) {
				$state['before'][] = $name;
			}
		}
		$state['phase'] = 'swap';
		wpmc_write_state( $state );
	}
	wpmc_close_site( $state );
	wpmc_each_file(
		$state,
		static function ( $file, $new, $old, $is_put ) {
			if ( $is_put && ! is_file( $new ) ) {
				return; // Done by an earlier try.
			}
			if ( ! is_file( $old ) && ( is_file( $file ) || is_link( $file ) ) ) {
				if ( $is_put ) {
					chmod( $new, fileperms( $file ) & 0777 );
				}
				wpmc_move( $file, $old );
			}
			if ( $is_put ) {
				wpmc_move( $new, $file );
			}
		}
	);
	$link    = wpmc_connect( $state );
	$present = wpmc_tables( $link );
	$tables  = wpmc_plan( $state )['tables'];
	if ( $tables && in_array( 'wpmc_new_0', $present, true ) ) {
		$moves = array();
		foreach ( $state['before'] as $index => $name ) {
			$moves[] = wpmc_name( $name ) . " TO `wpmc_old_$index`";
		}
		foreach ( $tables as $index => $name ) {
			$moves[] = "`wpmc_new_$index` TO " . wpmc_name( $name );
		}
		wpmc_query( $link, 'RENAME TABLE ' . implode( ', ', $moves ) );
	}
	wpmc_open_site( $state );
	wpmc_answer( array( 'cursor' => null ) );
}

/** Undoes everything, wherever the restore stopped. Does nothing once `commit` has begun. */
function wpmc_do_rollback( $state ) {
	if ( 'swap' === $state['phase'] ) {
		wpmc_close_site( $state );
		$link    = wpmc_connect( $state );
		$present = wpmc_tables( $link );
		$tables  = wpmc_plan( $state )['tables'];
		if ( in_array( 'wpmc_old_0', $present, true ) ) {
			$moves = array();
			foreach ( $tables as $index => $name ) {
				$moves[] = wpmc_name( $name ) . " TO `wpmc_new_$index`";
			}
			foreach ( $state['before'] as $index => $name ) {
				$moves[] = "`wpmc_old_$index` TO " . wpmc_name( $name );
			}
			wpmc_query( $link, 'RENAME TABLE ' . implode( ', ', $moves ) );
		}
		wpmc_each_file(
			$state,
			static function ( $file, $new, $old, $is_put ) {
				if ( is_file( $old ) || is_link( $old ) ) {
					wpmc_move( $old, $file );
				} elseif ( $is_put && ! is_file( $new ) && is_file( $file ) && ! is_file( $new . '.undone' ) ) {
					// The site did not have this file. The mark keeps a repeated request from
					// deleting a file that was put back a moment ago.
					unlink( $file );
				}
				if ( $is_put && ! is_file( $new ) ) {
					wpmc_make_folder( dirname( $new ) );
					touch( $new . '.undone' );
				}
			}
		);
		wpmc_open_site( $state );
		$state['phase'] = 'prepare';
		wpmc_write_state( $state );
	}
	wpmc_answer( array( 'cursor' => null ) );
}

/** Deletes everything of the restore. After a swap, what the site had before is gone then. */
function wpmc_do_commit( $state ) {
	$link    = wpmc_connect( $state );
	$foreign = $state['folder'] . '/foreign.sql';
	if ( 'commit' !== $state['phase'] ) {
		$state['phase']   = 'commit';
		$state['swapped'] = in_array( 'wpmc_old_0', wpmc_tables( $link ), true );
		wpmc_write_state( $state );
	}
	foreach ( wpmc_tables( $link ) as $name ) {
		if ( preg_match( '/^wpmc_(new|old)_\d+$/', $name ) ) {
			wpmc_query( $link, 'DROP TABLE ' . wpmc_name( $name ) );
		}
	}
	if ( $state['swapped'] && is_file( $foreign ) ) {
		foreach ( file( $foreign ) as $statement ) {
			// The site also works without these, so a failure is not worth a rollback.
			mysqli_query( $link, rtrim( $statement, ";\n" ) );
		}
		unlink( $foreign );
	}
	wpmc_delete( $state['folder'] . '/new', microtime( true ) + WPMC_SECONDS );
	wpmc_delete( $state['folder'] . '/old', microtime( true ) + WPMC_SECONDS );
	unlink( $state['script'] );
	wpmc_delete( $state['folder'], microtime( true ) + WPMC_SECONDS );
	wpmc_answer( array( 'cursor' => null ) );
}

/** Answers when the time is up, so that the next request goes on. */
function wpmc_delete( $path, $deadline ) {
	if ( is_link( $path ) || is_file( $path ) ) {
		unlink( $path );
		return;
	}
	if ( ! is_dir( $path ) ) {
		return;
	}
	foreach ( array_diff( scandir( $path ), array( '.', '..' ) ) as $name ) {
		if ( microtime( true ) > $deadline ) {
			wpmc_answer( array( 'cursor' => 0 ) );
		}
		wpmc_delete( $path . '/' . $name, $deadline );
	}
	rmdir( $path );
}

/** Runs in the restored WordPress: empties caches, and lets the dashboard log in again. */
function wpmc_wake( $state ) {
	global $wpdb;
	wp_cache_flush();
	do_action( 'litespeed_purge_all' );
	$user = get_user_by( 'login', $state['login']['user'] );
	if ( $user && $state['login']['passwords'] ) {
		$known = WP_Application_Passwords::get_user_application_passwords( $user->ID );
		$added = array_filter(
			$state['login']['passwords'],
			static function ( $password ) use ( $known ) {
				return ! in_array( $password['uuid'], array_column( $known, 'uuid' ), true );
			}
		);
		update_user_meta( $user->ID, WP_Application_Passwords::USERMETA_KEY_APPLICATION_PASSWORDS, array_merge( $known, array_values( $added ) ) );
		update_network_option( get_main_network_id(), WP_Application_Passwords::OPTION_KEY_IN_USE, true );
	}
	wpmc_answer( array( 'login' => (bool) $user ) );
}
