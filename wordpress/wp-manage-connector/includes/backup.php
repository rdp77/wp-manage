<?php
/**
 * Lets the dashboard read all files and tables of the site for a backup. The dashboard
 * builds the archive itself, so nothing is stored on the site.
 */

defined( 'ABSPATH' ) || exit;

// Below the usual limits of shared hosting for time and memory.
const WPMC_BACKUP_SECONDS = 8;
const WPMC_BACKUP_BYTES   = 8 * MB_IN_BYTES;
const WPMC_INSERT_BYTES   = 256 * KB_IN_BYTES;

// Made again by WordPress and plugins, or backups themselves.
const WPMC_BACKUP_SKIP = '#^wp-content/(cache|litespeed|upgrade|upgrade-temp-backup|updraft|ai1wm-backups|backups-dup-[^/]+|backup-[^/]+|backwpup-[^/]+|wpvividbackups|wpmc-[^/]+)$|^wp-content/debug\.log$|^\.maintenance$|^wpmc-restore-[^/]+\.php$|^wp-content/mu-plugins/wp-manage-recovery\.php$#';

add_action( 'rest_api_init', 'wpmc_register_backup_routes' );

/** A backup holds everything, so ask for the rights that already give full control. */
function wpmc_can_backup() {
	return current_user_can( 'manage_options' ) && current_user_can( 'install_plugins' ) && current_user_can( 'update_core' );
}

function wpmc_register_backup_routes() {
	$paths  = array(
		'type'     => 'array',
		'required' => true,
		'items'    => array( 'type' => 'string' ),
	);
	$routes = array(
		'info'  => array( 'GET', array() ),
		'list'  => array( 'POST', array( 'folders' => $paths ) ),
		'files' => array(
			'POST',
			array(
				'paths'  => $paths,
				'offset' => array(
					'type'    => 'integer',
					'minimum' => 0,
					'default' => 0,
				),
			),
		),
		'table' => array(
			'POST',
			array(
				'table' => array(
					'type'     => 'string',
					'required' => true,
				),
				'after' => array( 'type' => array( 'string', 'null' ) ),
			),
		),
	);
	foreach ( $routes as $name => list( $method, $args ) ) {
		register_rest_route(
			WPMC_NAMESPACE,
			'/backup/' . $name,
			array(
				'methods'             => $method,
				'callback'            => 'wpmc_backup_' . $name,
				'permission_callback' => 'wpmc_can_backup',
				'args'                => $args,
			)
		);
	}
}

/** Why this site cannot be backed up, or null. */
function wpmc_backup_problem() {
	if ( is_multisite() ) {
		return 'Backups of a multisite network are not supported.';
	}
	if ( untrailingslashit( wp_normalize_path( WP_CONTENT_DIR ) ) !== wp_normalize_path( ABSPATH ) . 'wp-content' ) {
		return 'The wp-content folder of this site is in an unusual place, which backups do not support.';
	}
	if ( ! $GLOBALS['wpdb']->dbh instanceof mysqli || ! function_exists( 'gzencode' ) ) {
		return 'The PHP of this site lacks mysqli or zlib.';
	}
	return null;
}

function wpmc_backup_info() {
	$problem = wpmc_backup_problem();
	if ( $problem ) {
		return new WP_Error( 'wpmc_backup_unsupported', $problem, array( 'status' => 409 ) );
	}
	return array(
		'url'       => home_url(),
		'wordpress' => get_bloginfo( 'version' ),
		'php'       => PHP_VERSION,
		'prefix'    => $GLOBALS['wpdb']->prefix,
		'tables'    => wpmc_backup_tables(),
	);
}

/** The tables of this site. The database can hold other sites too. */
function wpmc_backup_tables() {
	global $wpdb;
	// phpcs:ignore WordPress.DB.DirectDatabaseQuery
	$rows  = $wpdb->get_results( "SHOW FULL TABLES WHERE Table_type = 'BASE TABLE'", ARRAY_N );
	$names = array_column( (array) $rows, 0 );
	return array_values(
		array_filter(
			$names,
			static function ( $name ) use ( $wpdb ) {
				return 0 === strpos( $name, $wpdb->prefix ) && ! preg_match( '/^wpmc_(new|old)_\d+$/', $name );
			}
		)
	);
}

/** WordPress itself, without other folders next to it: those can be other sites. */
function wpmc_is_backup_path( $path ) {
	if ( preg_match( '#(^|/)\.\.?(/|$)|\\\\|\0|//|^/#', $path ) ) {
		return false;
	}
	for ( $part = $path; '.' !== $part; $part = dirname( $part ) ) {
		if ( preg_match( WPMC_BACKUP_SKIP, $part ) ) {
			return false;
		}
	}
	$first = strtok( $path, '/' );
	return $first === $path || in_array( $first, array( 'wp-admin', 'wp-includes', 'wp-content' ), true );
}

/** Lists the files in these folders. What is left when the time is up comes back in `folders`. */
function wpmc_backup_list( WP_REST_Request $request ) {
	$folders  = $request['folders'];
	$files    = array();
	$skipped  = array();
	$deadline = microtime( true ) + WPMC_BACKUP_SECONDS;
	while ( $folders && count( $files ) < 5000 && microtime( true ) < $deadline ) {
		$folder = array_shift( $folders );
		if ( '' !== $folder && ! wpmc_is_backup_path( $folder ) ) {
			continue;
		}
		// phpcs:ignore WordPress.PHP.NoSilencedErrors.Discouraged -- reported as skipped.
		$names = @scandir( ABSPATH . $folder );
		if ( false === $names ) {
			$skipped[] = $folder;
			continue;
		}
		foreach ( array_diff( $names, array( '.', '..' ) ) as $name ) {
			$path = '' === $folder ? $name : $folder . '/' . $name;
			$full = ABSPATH . $path;
			if ( ! wp_is_valid_utf8( $path ) ) {
				$skipped[] = $folder . '/?';
			} elseif ( is_dir( $full ) && ! is_link( $full ) ) {
				if ( '' !== $folder || in_array( $name, array( 'wp-admin', 'wp-includes', 'wp-content' ), true ) ) {
					$folders[] = $path;
				}
			} elseif ( wpmc_is_backup_path( $path ) ) {
				if ( is_file( $full ) && ! is_link( $full ) && is_readable( $full ) ) {
					$files[] = array( $path, filesize( $full ), filemtime( $full ) );
				} else {
					$skipped[] = $path;
				}
			}
		}
	}
	return compact( 'files', 'folders', 'skipped' );
}

/** Sends bytes instead of JSON. Compressed, because most of it is text. */
function wpmc_send_bytes( $bytes ) {
	while ( ob_get_level() ) {
		ob_end_clean();
	}
	header( 'Content-Type: application/octet-stream' );
	header( 'Cache-Control: no-store' );
	header( 'X-WPMC-Bytes: gzip' );
	echo gzencode( $bytes, 1 ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	exit;
}

/** A part of the answer: the length of a JSON header, that header, and bytes. */
function wpmc_frame( $header, $bytes ) {
	$json = wp_json_encode( $header, JSON_UNESCAPED_SLASHES );
	return pack( 'N', strlen( $json ) ) . $json . $bytes;
}

/** Sends files until the size limit. The offset belongs to the first one. */
function wpmc_backup_files( WP_REST_Request $request ) {
	$offset = $request['offset'];
	$answer = '';
	foreach ( $request['paths'] as $path ) {
		$room = WPMC_BACKUP_BYTES - strlen( $answer );
		if ( $room <= 0 ) {
			break;
		}
		$bytes = false;
		if ( wpmc_is_backup_path( $path ) && is_file( ABSPATH . $path ) && ! is_link( ABSPATH . $path ) ) {
			// phpcs:ignore WordPress.PHP.NoSilencedErrors.Discouraged, WordPress.WP.AlternativeFunctions
			$bytes = @file_get_contents( ABSPATH . $path, false, null, $offset, $room );
		}
		$answer .= wpmc_frame(
			array(
				'path'   => $path,
				'offset' => $offset,
				'size'   => false === $bytes ? 0 : filesize( ABSPATH . $path ),
				'length' => false === $bytes ? 0 : strlen( $bytes ),
				'gone'   => false === $bytes,
			),
			(string) $bytes
		);
		$offset  = 0;
	}
	wpmc_send_bytes( $answer );
}

/**
 * Sends the next rows of a table as SQL with one statement on each line. `next` is the
 * value for `after` in the next request, or null at the end.
 */
function wpmc_backup_table( WP_REST_Request $request ) {
	$table = $request['table'];
	if ( ! in_array( $table, wpmc_backup_tables(), true ) ) {
		return new WP_Error( 'wpmc_no_table', 'Table not found: ' . $table, array( 'status' => 404 ) );
	}
	$after   = $request['after'];
	$sql     = '';
	$foreign = '';
	if ( null === $after ) {
		list( $sql, $foreign ) = wpmc_table_structure( $table );
	}
	$result = wpmc_table_rows( $table, $after );
	if ( is_wp_error( $result ) ) {
		return $result;
	}
	$header = array(
		'next'    => $result['next'],
		'rows'    => $result['rows'],
		// Added at the very end of a restore, when all tables exist.
		'foreign' => $foreign,
	);
	wpmc_send_bytes( wpmc_frame( $header, $sql . $result['sql'] ) );
}

function wpmc_quote_name( $name ) {
	return '`' . str_replace( '`', '``', $name ) . '`';
}

function wpmc_table_structure( $table ) {
	global $wpdb;
	// phpcs:ignore WordPress.DB
	$create  = $wpdb->get_row( 'SHOW CREATE TABLE ' . wpmc_quote_name( $table ), ARRAY_N )[1];
	$lines   = explode( "\n", $create );
	$foreign = array();
	$kept    = array();
	foreach ( $lines as $line ) {
		if ( preg_match( '/^\s*CONSTRAINT .* FOREIGN KEY /', $line ) ) {
			$foreign[] = 'ADD ' . rtrim( trim( $line ), ',' );
		} else {
			$kept[] = rtrim( trim( $line ), ',' );
		}
	}
	$last = array_pop( $kept );
	$head = array_shift( $kept );
	return array(
		$head . implode( ', ', $kept ) . $last . ";\n",
		$foreign ? 'ALTER TABLE ' . wpmc_quote_name( $table ) . ' ' . implode( ', ', $foreign ) . ";\n" : '',
	);
}

function wpmc_table_rows( $table, $after ) {
	global $wpdb;
	// phpcs:ignore WordPress.DB
	$columns = $wpdb->get_results( 'SHOW COLUMNS FROM ' . wpmc_quote_name( $table ), ARRAY_A );
	$keys    = array();
	$binary  = array();
	$names   = array();
	$selects = array();
	$bits    = array();
	foreach ( $columns as $column ) {
		if ( 'PRI' === $column['Key'] ) {
			$keys[] = $column;
		}
		// The database computes these itself.
		if ( preg_match( '/\b(VIRTUAL|STORED|PERSISTENT) GENERATED\b/i', $column['Extra'] ) ) {
			continue;
		}
		$name    = wpmc_quote_name( $column['Field'] );
		$names[] = $name;
		// As numbers: MySQL would shorten a float, and send bits in a way that depends on PHP.
		$selects[] = preg_match( '/^(bit|float)/i', $column['Type'] ) ? $name . ' + 0' : $name;
		$bits[]    = 0 === stripos( $column['Type'], 'bit' );
		$binary[]  = (bool) preg_match( '/binary|blob|geometry|point|linestring|polygon|collection|^vector/i', $column['Type'] );
	}
	// About as many rows as fit in one answer.
	// phpcs:ignore WordPress.DB
	$average = (int) $wpdb->get_row( $wpdb->prepare( 'SHOW TABLE STATUS WHERE Name = %s', $table ), ARRAY_A )['Avg_row_length'];
	$limit   = max( 100, min( 20000, (int) ( WPMC_BACKUP_BYTES / max( 1, $average ) ) ) );
	$list    = implode( ', ', $names );
	$query   = 'SELECT ' . implode( ', ', $selects );
	$numeric = 1 === count( $keys ) && preg_match( '/int/i', $keys[0]['Type'] );
	$order   = $keys ? ' ORDER BY ' . implode( ', ', array_map( 'wpmc_quote_name', array_column( $keys, 'Field' ) ) ) : '';
	if ( $numeric ) {
		// Stays quick in large tables, and is not confused by rows that are added meanwhile.
		$key    = wpmc_quote_name( $keys[0]['Field'] );
		$where  = null === $after ? '' : ' WHERE ' . $key . ' > ' . ( preg_match( '/^-?\d+$/', $after ) ? $after : '0' );
		$query .= ", $key FROM " . wpmc_quote_name( $table ) . $where . $order . ' LIMIT ' . $limit;
	} else {
		$query .= ', NULL FROM ' . wpmc_quote_name( $table ) . $order . ' LIMIT ' . (int) $after . ', ' . $limit;
	}

	// Unbuffered: reads only until the size limit.
	$link = $wpdb->dbh;
	// phpcs:disable WordPress.DB.RestrictedFunctions
	$result = mysqli_query( $link, $query, MYSQLI_USE_RESULT );
	if ( ! $result ) {
		return new WP_Error( 'wpmc_query', $table . ': ' . mysqli_error( $link ), array( 'status' => 500 ) );
	}
	$insert   = 'INSERT INTO ' . wpmc_quote_name( $table ) . " ($list) VALUES ";
	$sql      = '';
	$line     = '';
	$rows     = 0;
	$next     = null;
	$deadline = microtime( true ) + WPMC_BACKUP_SECONDS;
	while ( $row = mysqli_fetch_row( $result ) ) {
		$key    = array_pop( $row );
		$values = array();
		foreach ( $row as $index => $value ) {
			if ( null === $value ) {
				$values[] = 'NULL';
			} elseif ( $bits[ $index ] ) {
				$values[] = $value; // In quotes it would be a text of bytes.
			} elseif ( $binary[ $index ] ) {
				$values[] = '' === $value ? "''" : '0x' . bin2hex( $value );
			} else {
				// Also escapes line breaks, so a statement stays on one line.
				$values[] = "'" . mysqli_real_escape_string( $link, $value ) . "'";
			}
		}
		$line .= ( '' === $line ? $insert : ',' ) . '(' . implode( ',', $values ) . ')';
		++$rows;
		if ( strlen( $line ) >= WPMC_INSERT_BYTES ) {
			$sql .= $line . ";\n";
			$line = '';
		}
		if ( $rows === $limit || strlen( $sql ) + strlen( $line ) >= WPMC_BACKUP_BYTES || microtime( true ) > $deadline ) {
			$next = $numeric ? $key : (string) ( (int) $after + $rows );
			break;
		}
	}
	$error = mysqli_error( $link );
	mysqli_free_result( $result );
	// phpcs:enable
	if ( $error ) {
		return new WP_Error( 'wpmc_query', $table . ': ' . $error, array( 'status' => 500 ) );
	}
	if ( '' !== $line ) {
		$sql .= $line . ";\n";
	}
	return compact( 'sql', 'rows', 'next' );
}
