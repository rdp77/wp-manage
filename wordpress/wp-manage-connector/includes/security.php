<?php
/**
 * Reads All-In-One Security, and unlocks addresses it locked out.
 */

defined( 'ABSPATH' ) || exit;

add_action( 'rest_api_init', 'wpmc_register_security_routes' );

function wpmc_register_security_routes() {
	register_rest_route(
		WPMC_NAMESPACE,
		'/security',
		array(
			'methods'             => 'GET',
			'callback'            => 'wpmc_security',
			'permission_callback' => 'wpmc_can_manage_security',
		)
	);

	register_rest_route(
		WPMC_NAMESPACE,
		'/unlock-ip',
		array(
			'methods'             => 'POST',
			'callback'            => 'wpmc_unlock_ip',
			'permission_callback' => 'wpmc_can_manage_security',
			'args'                => array(
				'ip' => array(
					'type'     => 'string',
					'format'   => 'ip',
					'required' => true,
				),
			),
		)
	);
}

function wpmc_can_manage_security() {
	return class_exists( 'AIOWPSecurity_Utility_Permissions' ) ? AIOWPSecurity_Utility_Permissions::has_manage_cap() : current_user_can( 'manage_options' );
}

/** Summarises All-In-One Security. It has no API of its own, so this uses its classes and tables. */
function wpmc_security() {
	if ( ! class_exists( 'AIO_WP_Security' ) ) {
		return new WP_Error( 'wpmc_no_aios', 'All-In-One Security is not active on this site.', array( 'status' => 409 ) );
	}
	global $wpdb;

	try {
		$manager = new AIOWPSecurity_Feature_Item_Manager();
		$manager->check_feature_status_and_recalculate_points();
		$inactive = array();
		foreach ( $manager->feature_items as $item ) {
			if ( ! $item->is_active() ) {
				$inactive[] = array(
					'id'     => $item->feature_id,
					'name'   => wpmc_plain_text( $item->feature_name ),
					'level'  => (int) $item->security_level,
					'points' => (int) $item->item_points,
				);
			}
		}

		$locked = array();
		foreach ( AIOWPSecurity_Utility::get_locked_ips() ?: array() as $row ) {
			$locked[] = array(
				'ip'     => $row['failed_login_ip'],
				'user'   => $row['user_login'],
				'reason' => $row['lock_reason'],
				'until'  => gmdate( 'c', (int) $row['released'] ),
			);
		}

		$since = time() - WEEK_IN_SECONDS;
		// phpcs:disable WordPress.DB
		$failed = $wpdb->get_results(
			$wpdb->prepare(
				'SELECT ip, COUNT(*) AS attempts, MAX( created ) AS latest FROM ' . AIOWPSEC_TBL_AUDIT_LOG . " WHERE event_type = 'failed_login' AND site_id = %d AND created > %d GROUP BY ip ORDER BY attempts DESC",
				get_current_blog_id(),
				$since
			),
			ARRAY_A
		);
		// phpcs:enable

		return array(
			'version'      => AIO_WP_SECURITY_VERSION,
			'score'        => (int) $manager->get_total_site_points(),
			'maxScore'     => (int) $manager->get_total_achievable_points(),
			'inactive'     => $inactive,
			'lockedIps'    => $locked,
			'failedLogins' => array(
				'days'  => 7,
				'total' => array_sum( array_column( $failed, 'attempts' ) ),
				'ips'   => array_map(
					static function ( $row ) {
						return array(
							'ip'       => $row['ip'],
							'attempts' => (int) $row['attempts'],
							'latest'   => gmdate( 'c', (int) $row['latest'] ),
						);
					},
					array_slice( $failed, 0, 5 )
				),
			),
		);
	} catch ( Throwable $error ) {
		// These are internals of All-In-One Security, so an update may change them.
		return new WP_Error( 'wpmc_aios_failed', 'All-In-One Security: ' . $error->getMessage(), array( 'status' => 500 ) );
	}
}

function wpmc_unlock_ip( WP_REST_Request $request ) {
	if ( ! class_exists( 'AIO_WP_Security' ) ) {
		return new WP_Error( 'wpmc_no_aios', 'All-In-One Security is not active on this site.', array( 'status' => 409 ) );
	}
	$locked = array_column( AIOWPSecurity_Utility::get_locked_ips() ?: array(), 'failed_login_ip' );
	if ( ! in_array( $request['ip'], $locked, true ) ) {
		return new WP_Error( 'wpmc_not_locked', $request['ip'] . ' is not locked.', array( 'status' => 409 ) );
	}
	if ( ! AIOWPSecurity_Utility::unlock_ip( $request['ip'] ) ) {
		return new WP_Error( 'wpmc_aios_failed', 'All-In-One Security could not unlock this address.', array( 'status' => 500 ) );
	}
	return array( 'unlocked' => $request['ip'] );
}
