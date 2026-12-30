<?php
/**
 * Abilities to list, read and save posts and pages, offered over MCP.
 */

defined( 'ABSPATH' ) || exit;

add_action( 'wp_abilities_api_init', 'wpmc_register_abilities' );
add_filter( 'mcp_adapter_default_server_config', 'wpmc_expose_abilities' );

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
