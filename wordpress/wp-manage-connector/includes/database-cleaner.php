<?php
/**
 * Reads and cleans the database with Advanced Database Cleaner, through the REST routes of that plugin.
 */

defined( 'ABSPATH' ) || exit;

/** Besides these, every kind of the general cleanup can be listed, such as "revisions". */
const WPMC_ADBC_KINDS = array( 'tables', 'options', 'transients', 'posts_meta', 'users_meta', 'post_types', 'cron_jobs' );

/** Our actions, with the route and the name that the plugin wants. %s is the kind. */
const WPMC_ADBC_ACTIONS = array(
	'optimize'     => array( 'optimize-%s', 'optimize_%s', array( 'tables' ) ),
	'repair'       => array( 'repair-%s', 'repair_%s', array( 'tables' ) ),
	'empty'        => array( 'empty-rows-%s', 'empty_rows_%s', array( 'tables' ) ),
	'autoload-on'  => array( 'set-autoload-to-yes-%s', 'set_autoload_to_yes_%s', array( 'options', 'transients' ) ),
	'autoload-off' => array( 'set-autoload-to-no-%s', 'set_autoload_to_no_%s', array( 'options', 'transients' ) ),
	'delete'       => array( 'delete-%s', 'delete_%s', WPMC_ADBC_KINDS ),
);

add_action( 'rest_api_init', 'wpmc_register_database_cleaner_routes' );

function wpmc_register_database_cleaner_routes() {
	$text    = array(
		'type'      => 'string',
		'minLength' => 1,
		'required'  => true,
	);
	$no_text = array(
		'type'    => 'string',
		'default' => '',
	);
	$number  = array(
		'type'    => 'integer',
		'minimum' => 1,
		'default' => 1,
	);
	wpmc_add_route( 'GET', '/database-cleaner', 'wpmc_database_cleaner' );
	wpmc_add_route(
		'GET',
		'/database-cleaner/items',
		'wpmc_database_items',
		array(
			'kind'   => $text,
			'page'   => $number,
			'limit'  => array(
				'maximum' => 100,
				'default' => 25,
			) + $number,
			'search' => $no_text,
			'filter' => array( 'enum' => array( '', 'expired', 'duplicated', 'unused', 'no-action', 'to-optimize', 'to-repair', 'autoload' ) ) + $no_text,
			'sort'   => array( 'enum' => array( '', 'size', 'name' ) ) + $no_text,
		)
	);
	wpmc_add_route( 'POST', '/database-cleaner/purge', 'wpmc_database_purge', array( 'kind' => $text ) );
	wpmc_add_route(
		'POST',
		'/database-cleaner/action',
		'wpmc_database_action',
		array(
			'kind'   => $text,
			'action' => array( 'enum' => array_keys( WPMC_ADBC_ACTIONS ) ) + $text,
			'items'  => array(
				'type'     => 'array',
				'items'    => array( 'type' => 'object' ),
				'minItems' => 1,
				'maxItems' => 100,
				'required' => true,
			),
		)
	);
	wpmc_add_route(
		'POST',
		'/database-cleaner/task',
		'wpmc_database_save_task',
		array(
			'id'        => $no_text,
			'name'      => $text,
			'frequency' => $text,
			'start'     => array( 'required' => true ) + $number,
			'active'    => array(
				'type'     => 'boolean',
				'required' => true,
			),
			'kinds'     => array(
				'type'     => 'array',
				'items'    => array( 'type' => 'string' ),
				'minItems' => 1,
				'required' => true,
			),
		)
	);
	wpmc_add_route( 'POST', '/database-cleaner/delete-task', 'wpmc_database_delete_task', array( 'id' => $text ) );
	wpmc_add_route( 'GET', '/database-cleaner/log', 'wpmc_database_log' );
	wpmc_add_route( 'POST', '/database-cleaner/clear-log', 'wpmc_database_clear_log' );
}

/** Runs $work with the plugin, and turns everything that goes wrong into a WP_Error. */
function wpmc_with_database_cleaner( callable $work ) {
	if ( ! defined( 'ADBC_REST_API_NAMESPACE' ) || ! class_exists( 'ADBC_Hardcoded_Items' ) ) {
		return new WP_Error( 'wpmc_no_database_cleaner', 'Advanced Database Cleaner 4 is not active on this site.', array( 'status' => 409 ) );
	}
	try {
		return $work();
	} catch ( Throwable $error ) {
		return new WP_Error( 'wpmc_database_cleaner_failed', 'Advanced Database Cleaner: ' . $error->getMessage(), array( 'status' => 500 ) );
	}
}

/** Calls a route of the plugin and returns its data. Throws when it refuses. */
function wpmc_adbc( $route, array $input = array(), $method = 'POST' ) {
	// The plugin insists on the nonce of a browser. The user is logged in and allowed already.
	$_SERVER['HTTP_X_WP_NONCE'] = wp_create_nonce( 'wp_rest' );
	$request                    = new WP_REST_Request( $method, '/' . ADBC_REST_API_NAMESPACE . '/' . $route );
	$request->set_header( 'content-type', 'application/json' );
	if ( 'POST' === $method ) {
		$request->set_body( wp_json_encode( (object) $input ) );
	}
	$answer = rest_do_request( $request )->get_data();
	if ( empty( $answer['success'] ) ) {
		throw new RuntimeException( wp_strip_all_tags( $answer['message'] ?? 'No answer.' ) );
	}
	return $answer['data'] ?? null;
}

function wpmc_database_cleaner() {
	return wpmc_with_database_cleaner(
		static function () {
			$general = wpmc_adbc( 'general-cleanup/get-general-data', array( 'itemsType' => array() ) );
			$cleanup = array();
			foreach ( $general['items'] as $kind => $found ) {
				$cleanup[] = array(
					'kind'     => $kind,
					'count'    => (int) $found['count'],
					'size'     => (int) $found['size'],
					'keepLast' => $found['keep_last'] ? $found['keep_last'] : null,
				);
			}
			$tasks = array();
			foreach ( wpmc_adbc( 'automation/list-tasks', array( 'status' => 'all' ) )['items'] as $id => $task ) {
				$tasks[] = wpmc_database_task( $task['id'] ?? $id, $task );
			}
			return array(
				'version'     => ADBC_PLUGIN_VERSION,
				'isPremium'   => 'PREMIUM' === ADBC_VERSION_TYPE,
				'cleanup'     => $cleanup,
				'tasks'       => $tasks,
				'frequencies' => array_merge( array( 'adbc_once' ), ADBC_Common_Utils::get_adbc_schedule_frequencies() ),
			);
		}
	);
}

function wpmc_database_task( $id, array $task ) {
	return array(
		'id'        => (string) $id,
		'name'      => $task['name'],
		'frequency' => $task['frequency'],
		'start'     => (int) $task['start_datetime'],
		'active'    => (bool) $task['active'],
		'kinds'     => array_keys( $task['operations'] ),
	);
}

function wpmc_database_items( WP_REST_Request $request ) {
	return wpmc_with_database_cleaner(
		static function () use ( $request ) {
			$kind    = $request['kind'];
			$is_main = in_array( $kind, WPMC_ADBC_KINDS, true );
			$list    = wpmc_adbc(
				$is_main ? 'get-' . str_replace( '_', '-', $kind ) . '-list' : 'general-cleanup/get-items',
				array(
					'itemsType'    => $kind,
					'currentPage'  => $request['page'],
					'itemsPerPage' => $request['limit'],
					'search'       => $request['search'],
					'searchIn'     => 'name',
				) + wpmc_adbc_filter( $request['filter'] ) + wpmc_adbc_sort( $kind, $request['sort'] )
			);
			$total   = (int) $list['total_items'];
			return array(
				'total' => $total,
				'page'  => (int) $list['real_current_page'],
				'pages' => max( 1, (int) ceil( $total / $request['limit'] ) ),
				'items' => array_map(
					static function ( $row ) use ( $kind ) {
						return wpmc_database_item( $kind, (array) $row );
					},
					array_values( $list['items'] )
				),
			);
		}
	);
}

function wpmc_adbc_filter( $filter ) {
	$filters = array(
		'expired'     => array( 'expired' => 'yes' ),
		'duplicated'  => array( 'duplicated' => 'yes' ),
		'unused'      => array( 'unused' => 'yes' ),
		'no-action'   => array( 'hasAction' => 'no' ),
		'to-optimize' => array( 'tableStatus' => 'to_optimize' ),
		'to-repair'   => array( 'tableStatus' => 'to_repair' ),
		'autoload'    => array( 'autoload' => 'yes' ),
	);
	return $filters[ $filter ] ?? array();
}

function wpmc_adbc_sort( $kind, $sort ) {
	$names = array(
		'tables'     => 'table_name',
		'options'    => 'option_name',
		'transients' => 'transient_name',
		'posts_meta' => 'meta_key',
		'users_meta' => 'meta_key',
	);
	if ( 'size' === $sort ) {
		return array(
			'sortBy'    => 'size',
			'sortOrder' => 'DESC',
		);
	}
	return 'name' === $sort && isset( $names[ $kind ] ) ? array(
		'sortBy'    => $names[ $kind ],
		'sortOrder' => 'ASC',
	) : array();
}

/** Without the stored value: it can hold a password. */
function wpmc_database_item( $kind, array $row ) {
	$name = '';
	foreach ( array( 'table_name', 'name', 'post_title', 'comment_author', 'meta_key', 'hook', 'title', 'email' ) as $key ) {
		if ( '' === $name && ! empty( $row[ $key ] ) && is_scalar( $row[ $key ] ) ) {
			$name = wpmc_plain_text( $row[ $key ] );
		}
	}
	$number = static function ( $key ) use ( $row ) {
		return isset( $row[ $key ] ) && is_numeric( $row[ $key ] ) ? (int) $row[ $key ] : null;
	};
	return array(
		'key'         => $row['composite_id'],
		'name'        => '' !== $name ? $name : 'ID ' . ( $row['composite_id']['id'] ?? '?' ),
		'size'        => $number( 'size' ),
		'rows'        => $number( 'rows' ),
		'overhead'    => $number( 'raw_overhead' ),
		'posts'       => $number( 'posts_count' ),
		'autoload'    => $row['autoload'] ?? null,
		'isExpired'   => 'yes' === ( $row['expired'] ?? '' ),
		'nextRun'     => 'cron_jobs' === $kind ? $number( 'timestamp' ) : null,
		'hasNoAction' => 'no' === ( $row['has_action'] ?? '' ),
		'isProtected' => ! wpmc_database_unprotected( $kind, array( $row['composite_id'] ) ),
	);
}

/**
 * Leaves out what belongs to WordPress itself or to this connector, whatever the settings of the plugin say.
 * The plugin does not know Application Passwords, without which this app cannot log in.
 */
function wpmc_database_unprotected( $kind, array $items ) {
	if ( ! in_array( $kind, WPMC_ADBC_KINDS, true ) ) {
		return $items;
	}
	$items = array_filter(
		$items,
		static function ( $item ) {
			return ! preg_match( '/^(_application_passwords$|using_application_passwords$|session_tokens$|wpmc_)/', (string) ( $item['name'] ?? '' ) );
		}
	);
	return ADBC_Hardcoded_Items::instance()->exclude_hardcoded_items_from_selected_items( $items, $kind, 'wp' );
}

function wpmc_database_purge( WP_REST_Request $request ) {
	return wpmc_with_database_cleaner(
		static function () use ( $request ) {
			ignore_user_abort( true );
			$result = wpmc_adbc( 'general-cleanup/purge-items', array( 'itemsType' => $request['kind'] ) );
			return array( 'deleted' => (int) $result['purged'] );
		}
	);
}

function wpmc_database_action( WP_REST_Request $request ) {
	return wpmc_with_database_cleaner(
		static function () use ( $request ) {
			$kind   = $request['kind'];
			$action = $request['action'];
			$items  = $request['items'];
			ignore_user_abort( true );
			if ( 'delete' === $action && ! in_array( $kind, WPMC_ADBC_KINDS, true ) ) {
				$result = wpmc_adbc(
					'general-cleanup/delete-items',
					array(
						'itemsType'     => $kind,
						'actionType'    => 'delete_' . $kind,
						'selectedItems' => $items,
					)
				);
				return array(
					'done'      => (int) $result['deleted'],
					'protected' => 0,
				);
			}
			list( $route, $name, $kinds ) = WPMC_ADBC_ACTIONS[ $action ];
			if ( ! in_array( $kind, $kinds, true ) ) {
				return new WP_Error( 'wpmc_database_action', 'This cannot be done with these items.', array( 'status' => 400 ) );
			}
			// Maintenance changes no data.
			$allowed = in_array( $action, array( 'optimize', 'repair' ), true ) ? $items : wpmc_database_unprotected( $kind, $items );
			if ( ! $allowed ) {
				return new WP_Error( 'wpmc_database_protected', 'These belong to WordPress itself, so nothing was changed.', array( 'status' => 409 ) );
			}
			$route  = 'delete' === $action && 'post_types' === $kind ? 'delete-posts-by-post-type' : sprintf( $route, str_replace( '_', '-', $kind ) );
			$failed = wpmc_adbc(
				$route,
				array(
					'actionType'    => sprintf( $name, $kind ),
					'selectedItems' => $allowed,
				)
			);
			return array(
				'done'      => count( $allowed ) - (int) $failed,
				'protected' => count( $items ) - count( $allowed ),
			);
		}
	);
}

function wpmc_database_save_task( WP_REST_Request $request ) {
	return wpmc_with_database_cleaner(
		static function () use ( $request ) {
			$id         = $request['id'];
			$operations = array();
			if ( '' !== $id ) {
				// Keeps what each kind should leave, which is set in the plugin.
				$operations = (array) wpmc_adbc( 'automation/get-task', array( 'id' => $id ) )['operations'];
			}
			$task = array(
				'name'           => sanitize_text_field( $request['name'] ),
				'frequency'      => $request['frequency'],
				'start_datetime' => $request['start'],
				'type'           => 'general_cleanup',
				'active'         => $request['active'],
				'operations'     => array_intersect_key( $operations, array_flip( $request['kinds'] ) ) + array_fill_keys( $request['kinds'], 'default' ),
			);
			wpmc_adbc( '' === $id ? 'automation/create-task' : 'automation/update-task', '' === $id ? $task : $task + array( 'id' => $id ) );
			return array( 'saved' => true );
		}
	);
}

function wpmc_database_delete_task( WP_REST_Request $request ) {
	return wpmc_with_database_cleaner(
		static function () use ( $request ) {
			wpmc_adbc( 'automation/delete-task', array( 'id' => $request['id'] ) );
			return array( 'deleted' => true );
		}
	);
}

function wpmc_database_log() {
	return wpmc_with_database_cleaner(
		static function () {
			$log = wpmc_adbc( 'get-logs-content', array( 'log_type' => 'debug' ) );
			return array( 'content' => is_array( $log['content'] ) ? implode( "\n", $log['content'] ) : (string) $log['content'] );
		}
	);
}

function wpmc_database_clear_log() {
	return wpmc_with_database_cleaner(
		static function () {
			wpmc_adbc( 'clear-logs-content' );
			return array( 'cleared' => true );
		}
	);
}
