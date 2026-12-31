<?php
/**
 * Lists themes and updates them.
 */

defined( 'ABSPATH' ) || exit;

add_action( 'rest_api_init', 'wpmc_register_theme_routes' );

function wpmc_register_theme_routes() {
	$theme_arg = array(
		'theme' => array(
			'type'     => 'string',
			'required' => true,
		),
	);
	$route     = array(
		'methods'             => 'POST',
		'permission_callback' => static function () {
			return current_user_can( 'update_themes' );
		},
	);
	register_rest_route(
		WPMC_NAMESPACE,
		'/update-theme',
		$route + array(
			'callback' => 'wpmc_update_theme',
			'args'     => $theme_arg,
		)
	);
	register_rest_route(
		WPMC_NAMESPACE,
		'/theme-auto-update',
		$route + array(
			'callback' => 'wpmc_set_theme_auto_update',
			'args'     => $theme_arg + array(
				'enabled' => array(
					'type'     => 'boolean',
					'required' => true,
				),
			),
		)
	);
}

function wpmc_themes() {
	$updates     = get_site_transient( 'update_themes' );
	$available   = isset( $updates->response ) ? $updates->response : array();
	$auto_update = (array) get_site_option( 'auto_update_themes', array() );
	$themes      = array();
	foreach ( wp_get_themes() as $slug => $theme ) {
		$slug     = (string) $slug;
		$themes[] = array(
			'slug'            => $slug,
			'name'            => wpmc_plain_text( $theme->get( 'Name' ) ),
			'version'         => (string) $theme->get( 'Version' ),
			'active'          => in_array( $slug, array( get_stylesheet(), get_template() ), true ),
			'newVersion'      => isset( $available[ $slug ]['new_version'] ) ? $available[ $slug ]['new_version'] : null,
			// As with plugins: some need a licence first.
			'canUpdate'       => ! empty( $available[ $slug ]['package'] ),
			'autoUpdate'      => in_array( $slug, $auto_update, true ),
			'previousVersion' => wpmc_previous_version( WPMC_THEME_PREFIX . $slug, (string) $theme->get( 'Version' ) ),
		);
	}
	return $themes;
}

function wpmc_find_theme( $slug ) {
	$themes = wp_get_themes();
	return isset( $themes[ $slug ] ) ? $themes[ $slug ] : new WP_Error( 'wpmc_unknown_theme', 'Theme not found: ' . $slug, array( 'status' => 404 ) );
}

function wpmc_update_theme( WP_REST_Request $request ) {
	wpmc_load_admin_files();

	$slug  = $request['theme'];
	$theme = wpmc_find_theme( $slug );
	if ( is_wp_error( $theme ) ) {
		return $theme;
	}
	$ready = wpmc_check_filesystem();
	if ( is_wp_error( $ready ) ) {
		return $ready;
	}

	wp_update_themes();
	$updates = get_site_transient( 'update_themes' );
	if ( empty( $updates->response[ $slug ] ) ) {
		return new WP_Error( 'wpmc_no_update', $theme->get( 'Name' ) . ' is already up to date.', array( 'status' => 409 ) );
	}

	ignore_user_abort( true );
	$skin     = new WP_Ajax_Upgrader_Skin();
	$upgrader = new Theme_Upgrader( $skin );
	$error    = wpmc_upgrade_error( $skin, $upgrader->bulk_upgrade( array( $slug ) ), $slug );
	if ( $error ) {
		return $error;
	}
	wp_clean_themes_cache( false );
	return array( 'version' => wp_get_theme( $slug )->get( 'Version' ) );
}

function wpmc_set_theme_auto_update( WP_REST_Request $request ) {
	wpmc_load_admin_files();

	$slug  = $request['theme'];
	$theme = wpmc_find_theme( $slug );
	if ( is_wp_error( $theme ) ) {
		return $theme;
	}
	if ( ! wp_is_auto_update_enabled_for_type( 'theme' ) ) {
		return new WP_Error( 'wpmc_auto_updates_off', 'Automatic theme updates are disabled on this site.', array( 'status' => 409 ) );
	}
	wpmc_save_auto_update( 'auto_update_themes', $slug, $request['enabled'] );
	return array( 'autoUpdate' => (bool) $request['enabled'] );
}
