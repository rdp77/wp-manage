<?php
/**
 * Plugin Name: WP Manage Connector
 * Description: Lets a WP Manage dashboard check and run WordPress and plugin updates, and exposes basic content tools over MCP.
 * Version: 1.0.0
 * Requires at least: 6.9
 * Requires PHP: 7.4
 * License: GPL-2.0-or-later
 */

defined( 'ABSPATH' ) || exit;

const WPMC_NAMESPACE = 'wp-manage/v1';

add_action( 'rest_api_init', 'wpmc_register_routes' );
add_action( 'wp_abilities_api_init', 'wpmc_register_abilities' );
add_filter( 'mcp_adapter_default_server_config', 'wpmc_expose_abilities' );

function wpmc_register_routes() {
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

	if ( $request['refresh'] || ! get_site_transient( 'update_core' ) || ! get_site_transient( 'update_plugins' ) ) {
		wp_version_check( array(), true );
		wp_clean_plugins_cache( true );
		wp_update_plugins();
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
			'self'       => plugin_basename( __FILE__ ) === $file,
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

	ignore_user_abort( true );
	$skin     = new WP_Ajax_Upgrader_Skin();
	$upgrader = new Plugin_Upgrader( $skin );
	// bulk_upgrade() keeps an active plugin active; upgrade() would deactivate it.
	$results = $upgrader->bulk_upgrade( array( $file ) );

	$error = null;
	if ( is_wp_error( $skin->result ) ) {
		$error = $skin->result;
	} elseif ( $skin->get_errors()->has_errors() ) {
		$error = $skin->get_errors();
	} elseif ( ! is_array( $results ) || empty( $results[ $file ] ) ) {
		$error = new WP_Error( 'wpmc_update_failed', 'The update could not be installed.' );
	} elseif ( is_wp_error( $results[ $file ] ) ) {
		$error = $results[ $file ];
	}
	if ( $error ) {
		return new WP_Error( $error->get_error_code(), wp_strip_all_tags( $error->get_error_message() ), array( 'status' => 500 ) );
	}

	wp_clean_plugins_cache( false );
	$plugin = wpmc_find_plugin( $file );
	return is_wp_error( $plugin ) ? $plugin : array( 'version' => $plugin['Version'] );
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
		if ( plugin_basename( __FILE__ ) === $file ) {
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

	$enabled = array_diff( (array) get_site_option( 'auto_update_plugins', array() ), array( $file ) );
	if ( $request['enabled'] ) {
		$enabled[] = $file;
	}
	update_site_option( 'auto_update_plugins', array_values( $enabled ) );
	return array( 'autoUpdate' => (bool) $request['enabled'] );
}

function wpmc_register_abilities() {
	$can_edit = static function () {
		return current_user_can( 'edit_posts' ) || current_user_can( 'edit_pages' );
	};

	wp_register_ability(
		'wp-manage/list-content',
		array(
			'label'               => 'List posts or pages',
			'description'         => 'Lists posts or pages, most recently modified first. Reports whether each one is built with Elementor.',
			'category'            => 'site',
			'input_schema'        => array(
				'type'                 => 'object',
				'properties'           => array(
					'type'   => array(
						'type'    => 'string',
						'enum'    => array( 'post', 'page' ),
						'default' => 'post',
					),
					'search' => array( 'type' => 'string' ),
					'page'   => array(
						'type'    => 'integer',
						'minimum' => 1,
						'default' => 1,
					),
				),
				'additionalProperties' => false,
				'default'              => array(),
			),
			'execute_callback'    => static function ( $input = array() ) {
				$query = new WP_Query(
					array(
						'post_type'      => isset( $input['type'] ) ? $input['type'] : 'post',
						'post_status'    => array( 'publish', 'draft', 'pending', 'future', 'private' ),
						's'              => isset( $input['search'] ) ? $input['search'] : '',
						'paged'          => isset( $input['page'] ) ? $input['page'] : 1,
						'posts_per_page' => 20,
						'orderby'        => 'modified',
					)
				);
				$posts = array_filter(
					$query->posts,
					static function ( $post ) {
						return current_user_can( 'edit_post', $post->ID );
					}
				);
				return array(
					'items'      => array_values( array_map( 'wpmc_describe_post', $posts ) ),
					'totalPages' => (int) $query->max_num_pages,
				);
			},
			'permission_callback' => $can_edit,
			'meta'                => array(
				'public'      => true,
				'annotations' => array( 'readonly' => true ),
			),
		)
	);

	wp_register_ability(
		'wp-manage/get-content',
		array(
			'label'               => 'Read a post or page',
			'description'         => 'Returns one post or page including its raw content.',
			'category'            => 'site',
			'input_schema'        => array(
				'type'                 => 'object',
				'properties'           => array( 'id' => array( 'type' => 'integer' ) ),
				'required'             => array( 'id' ),
				'additionalProperties' => false,
			),
			'execute_callback'    => static function ( $input ) {
				$post = wpmc_editable_post( $input['id'] );
				return is_wp_error( $post ) ? $post : wpmc_describe_post( $post ) + array( 'content' => $post->post_content );
			},
			'permission_callback' => $can_edit,
			'meta'                => array(
				'public'      => true,
				'annotations' => array( 'readonly' => true ),
			),
		)
	);

	wp_register_ability(
		'wp-manage/save-content',
		array(
			'label'               => 'Create or edit a post or page',
			'description'         => 'Creates a post or page, or edits an existing one when id is given. Only the given fields change. New items are drafts unless status is set. The content of Elementor-built pages must be edited with Elementor tools instead.',
			'category'            => 'site',
			'input_schema'        => array(
				'type'                 => 'object',
				'properties'           => array(
					'id'      => array( 'type' => 'integer' ),
					'type'    => array(
						'type'        => 'string',
						'enum'        => array( 'post', 'page' ),
						'description' => 'Only used when creating.',
					),
					'title'   => array( 'type' => 'string' ),
					'content' => array(
						'type'        => 'string',
						'description' => 'HTML or block markup.',
					),
					'status'  => array(
						'type' => 'string',
						'enum' => array( 'draft', 'publish', 'private' ),
					),
				),
				'additionalProperties' => false,
			),
			'execute_callback'    => 'wpmc_save_content',
			'permission_callback' => $can_edit,
			'meta'                => array(
				'public'      => true,
				'annotations' => array(
					'readonly'    => false,
					'destructive' => true,
				),
			),
		)
	);
}

/** Lists the abilities as direct tools, so clients see their names and read-only hints. */
function wpmc_expose_abilities( $config ) {
	if ( is_array( $config ) ) {
		$config['tools'] = array_merge(
			isset( $config['tools'] ) ? (array) $config['tools'] : array(),
			array( 'wp-manage/list-content', 'wp-manage/get-content', 'wp-manage/save-content' )
		);
	}
	return $config;
}

function wpmc_describe_post( $post ) {
	return array(
		'id'        => $post->ID,
		'type'      => $post->post_type,
		'title'     => $post->post_title,
		'status'    => $post->post_status,
		'url'       => get_permalink( $post ),
		'modified'  => $post->post_modified_gmt,
		'elementor' => 'builder' === get_post_meta( $post->ID, '_elementor_edit_mode', true ),
	);
}

function wpmc_editable_post( $id ) {
	$post = get_post( $id );
	if ( ! $post || ! in_array( $post->post_type, array( 'post', 'page' ), true ) || ! current_user_can( 'edit_post', $post->ID ) ) {
		return new WP_Error( 'wpmc_not_found', 'No editable post or page has this id.' );
	}
	return $post;
}

function wpmc_save_content( $input ) {
	$data = array();

	if ( ! empty( $input['id'] ) ) {
		$post = wpmc_editable_post( $input['id'] );
		if ( is_wp_error( $post ) ) {
			return $post;
		}
		if ( isset( $input['content'] ) && 'builder' === get_post_meta( $post->ID, '_elementor_edit_mode', true ) ) {
			return new WP_Error( 'wpmc_elementor', 'This page is built with Elementor. Edit its content with the Elementor tools.' );
		}
		$type       = get_post_type_object( $post->post_type );
		$data['ID'] = $post->ID;
	} else {
		$type = get_post_type_object( isset( $input['type'] ) ? $input['type'] : 'post' );
		if ( ! current_user_can( $type->cap->create_posts ) ) {
			return new WP_Error( 'wpmc_forbidden', 'You cannot create this kind of content.' );
		}
		$data['post_type']   = $type->name;
		$data['post_status'] = 'draft';
	}

	if ( isset( $input['status'] ) ) {
		if ( 'draft' !== $input['status'] && ! current_user_can( $type->cap->publish_posts ) ) {
			return new WP_Error( 'wpmc_forbidden', 'You cannot publish this kind of content.' );
		}
		$data['post_status'] = $input['status'];
	}
	if ( isset( $input['title'] ) ) {
		$data['post_title'] = $input['title'];
	}
	if ( isset( $input['content'] ) ) {
		$data['post_content'] = $input['content'];
	}

	$data = wp_slash( $data );
	$id   = isset( $data['ID'] ) ? wp_update_post( $data, true ) : wp_insert_post( $data, true );
	return is_wp_error( $id ) ? $id : wpmc_describe_post( get_post( $id ) );
}
