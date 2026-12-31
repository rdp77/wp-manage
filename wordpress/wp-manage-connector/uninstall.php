<?php
/**
 * Removes the stored plugin versions and keyword ideas when the connector is deleted in wp-admin.
 */

defined( 'WP_UNINSTALL_PLUGIN' ) || exit;

require_once __DIR__ . '/includes/recovery.php';

$wpmc_folder = get_site_option( 'wpmc_previous_folder' );
if ( $wpmc_folder ) {
	wpmc_delete_tree( WP_CONTENT_DIR . '/' . $wpmc_folder );
}
wpmc_delete_tree( wpmc_recovery_loader() );
delete_site_option( 'wpmc_previous_folder' );
delete_site_option( WPMC_PREVIOUS_OPTION );
delete_site_option( WPMC_RECOVERY_OPTION );
delete_option( 'wpmc_turnau_ideas' );
delete_option( 'wpmc_turnau_refresh' );
