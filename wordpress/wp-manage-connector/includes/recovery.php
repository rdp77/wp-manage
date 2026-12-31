<?php
/**
 * Puts the previous version of a plugin or theme back, or turns a new plugin off.
 *
 * A small must-use plugin loads this file before all normal plugins while a change is
 * recent, so it works even when that change stops WordPress from loading. Use only
 * what exists that early: no login, no admin functions and no pluggable functions.
 */

defined( 'ABSPATH' ) || exit;

const WPMC_PREVIOUS_OPTION = 'wpmc_previous_versions';
const WPMC_RECOVERY_OPTION = 'wpmc_recovery';

/** Marks a theme where otherwise the main file of a plugin stands. */
const WPMC_THEME_PREFIX = 'theme:';

function wpmc_recovery_loader() {
	return WPMU_PLUGIN_DIR . '/wp-manage-recovery.php';
}

/** Answers the dashboard when it sends the key it got before the change. */
function wpmc_handle_recovery() {
	$recovery = get_site_option( WPMC_RECOVERY_OPTION );
	if ( ! is_array( $recovery ) || time() > $recovery['expires'] ) {
		delete_site_option( WPMC_RECOVERY_OPTION );
		// phpcs:ignore WordPress.PHP.NoSilencedErrors.Discouraged -- tried again on the next request.
		@unlink( wpmc_recovery_loader() );
		return;
	}
	// phpcs:disable WordPress.Security.NonceVerification.Missing -- the key takes the place of a nonce.
	$key = isset( $_POST['wpmc_recovery_key'] ) && is_string( $_POST['wpmc_recovery_key'] ) ? $_POST['wpmc_recovery_key'] : '';
	// phpcs:enable
	if ( '' === $key || ! hash_equals( $recovery['hash'], hash( 'sha256', $key ) ) ) {
		return;
	}
	// The key works once.
	delete_site_option( WPMC_RECOVERY_OPTION );
	if ( ! empty( $recovery['deactivate'] ) ) {
		$result = wpmc_force_deactivate( $recovery['plugin'] );
	} else {
		$result = wpmc_restore_previous( $recovery['plugin'] );
		$result = is_wp_error( $result ) ? $result : array( 'version' => $result );
	}
	header( 'Content-Type: application/json' );
	header( 'Cache-Control: no-store' );
	echo wp_json_encode( is_wp_error( $result ) ? array( 'error' => $result->get_error_message() ) : $result );
	exit;
}

/** Without the hooks of the plugin, because it may not load. */
function wpmc_force_deactivate( $file ) {
	update_option( 'active_plugins', array_values( array_diff( (array) get_option( 'active_plugins', array() ), array( $file ) ) ) );
	return array( 'deactivated' => true );
}

function wpmc_previous_versions() {
	return (array) get_site_option( WPMC_PREVIOUS_OPTION, array() );
}

/** Returns the version that is back, or an error. The present version stays when it fails. */
function wpmc_restore_previous( $file ) {
	$versions = wpmc_previous_versions();
	$copy     = isset( $versions[ $file ] ) ? WP_CONTENT_DIR . '/' . $versions[ $file ]['path'] : '';
	if ( ! $copy || ! file_exists( $copy ) ) {
		return new WP_Error( 'wpmc_no_previous', 'There is no previous version to put back.', array( 'status' => 409 ) );
	}

	$target = wpmc_item_folder( $file );
	$aside  = $copy . '-replaced';
	wpmc_delete_tree( $aside );
	// phpcs:disable WordPress.PHP.NoSilencedErrors.Discouraged, WordPress.WP.AlternativeFunctions.rename_rename -- WP_Filesystem does not exist this early.
	if ( file_exists( $target ) && ! @rename( $target, $aside ) ) {
		return new WP_Error( 'wpmc_restore_failed', 'The present version could not be moved away.', array( 'status' => 500 ) );
	}
	if ( ! @rename( $copy, $target ) ) {
		@rename( $aside, $target );
		return new WP_Error( 'wpmc_restore_failed', 'The previous version could not be put back.', array( 'status' => 500 ) );
	}
	// phpcs:enable
	wpmc_delete_tree( $aside );

	$version = $versions[ $file ]['version'];
	unset( $versions[ $file ] );
	update_site_option( WPMC_PREVIOUS_OPTION, $versions );
	// Otherwise WordPress installs the same version again tonight.
	$theme     = wpmc_theme_slug( $file );
	$option    = null === $theme ? 'auto_update_plugins' : 'auto_update_themes';
	$automatic = (array) get_site_option( $option, array() );
	update_site_option( $option, array_values( array_diff( $automatic, array( null === $theme ? $file : $theme ) ) ) );
	delete_site_transient( null === $theme ? 'update_plugins' : 'update_themes' );
	wp_cache_delete( 'plugins', 'plugins' );
	if ( function_exists( 'opcache_reset' ) ) {
		// phpcs:ignore WordPress.PHP.NoSilencedErrors.Discouraged -- some hosts forbid it.
		@opcache_reset();
	}
	return $version;
}

/** Null for a plugin. */
function wpmc_theme_slug( $item ) {
	return 0 === strpos( $item, WPMC_THEME_PREFIX ) ? substr( $item, strlen( WPMC_THEME_PREFIX ) ) : null;
}

/** The folder of a plugin, or its file when it has no folder. */
function wpmc_plugin_path( $file ) {
	return '.' === dirname( $file ) ? $file : dirname( $file );
}

/** Where a plugin or theme is. WordPress does not know its theme folders this early. */
function wpmc_item_folder( $item ) {
	$theme = wpmc_theme_slug( $item );
	return null === $theme ? WP_PLUGIN_DIR . '/' . wpmc_plugin_path( $item ) : WP_CONTENT_DIR . '/themes/' . $theme;
}

function wpmc_delete_tree( $path ) {
	// phpcs:disable WordPress.WP.AlternativeFunctions, WordPress.PHP.NoSilencedErrors.Discouraged
	// A link is removed itself, never what it points to.
	if ( is_link( $path ) || is_file( $path ) ) {
		@unlink( $path );
		return;
	}
	if ( ! is_dir( $path ) ) {
		return;
	}
	foreach ( array_diff( (array) scandir( $path ), array( '.', '..' ) ) as $name ) {
		wpmc_delete_tree( $path . '/' . $name );
	}
	@rmdir( $path );
	// phpcs:enable
}
