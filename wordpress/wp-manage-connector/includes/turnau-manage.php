<?php
/**
 * Manages the keyword list, recipes and log of Turnau.
 */

defined( 'ABSPATH' ) || exit;

const WPMC_LOG_PER_PAGE = 50;

add_action( 'rest_api_init', 'wpmc_register_turnau_manage_routes' );

function wpmc_register_turnau_manage_routes() {
	$text = array(
		'type'     => 'string',
		'required' => true,
	);
	wpmc_add_route(
		'POST',
		'/turnau/bulk',
		'wpmc_turnau_bulk',
		array(
			'action' => array( 'enum' => array( 'queue', 'unqueue', 'delete' ) ) + $text,
			'ids'    => array(
				'type'     => 'array',
				'items'    => array( 'type' => 'integer' ),
				'minItems' => 1,
				'maxItems' => 100,
				'required' => true,
			),
		)
	);
	wpmc_add_route(
		'POST',
		'/turnau/recipe',
		'wpmc_turnau_save_recipe',
		array(
			'id'           => array(
				'type'    => 'string',
				'default' => '',
			),
			'name'         => $text,
			'instructions' => $text,
		)
	);
	wpmc_add_route( 'POST', '/turnau/delete-recipe', 'wpmc_turnau_delete_recipe', array( 'id' => $text ) );
	wpmc_add_route( 'POST', '/turnau/resume', 'wpmc_turnau_resume' );
	wpmc_add_route( 'GET', '/turnau/log', 'wpmc_turnau_log', wpmc_log_args() );
	wpmc_add_route( 'POST', '/turnau/clear-log', 'wpmc_turnau_clear_log' );
}

function wpmc_log_args() {
	return array(
		'level' => array(
			'type'    => 'string',
			'enum'    => array( '', 'info', 'warning', 'error' ),
			'default' => '',
		),
		'page'  => array(
			'type'    => 'integer',
			'minimum' => 1,
			'default' => 1,
		),
	);
}

function wpmc_turnau_bulk( WP_REST_Request $request ) {
	return wpmc_with_turnau(
		static function () use ( $request ) {
			$ids = $request['ids'];
			switch ( $request['action'] ) {
				case 'queue':
					$changed = Turnau\Keywords::queue( $ids );
					break;
				case 'unqueue':
					$changed = Turnau\Keywords::unqueue( $ids );
					break;
				default:
					$changed = Turnau\Keywords::delete( $ids );
			}
			return array( 'changed' => $changed );
		}
	);
}

function wpmc_turnau_recipes() {
	$recipes = array();
	foreach ( Turnau\Recipes::all() as $id => $recipe ) {
		$recipes[] = array(
			'id'           => (string) $id,
			'name'         => $recipe['name'],
			'instructions' => $recipe['instructions'],
			'isDefault'    => Turnau\Settings::get( 'recipe' ) === (string) $id,
		);
	}
	return $recipes;
}

function wpmc_turnau_save_recipe( WP_REST_Request $request ) {
	return wpmc_with_turnau(
		static function () use ( $request ) {
			$name = sanitize_text_field( $request['name'] );
			$text = sanitize_textarea_field( $request['instructions'] );
			if ( '' === $name || '' === $text ) {
				return new WP_Error( 'wpmc_recipe', 'A recipe needs a name and instructions.', array( 'status' => 400 ) );
			}
			Turnau\Recipes::save( sanitize_key( $request['id'] ), $name, $text );
			return array( 'saved' => true );
		}
	);
}

function wpmc_turnau_delete_recipe( WP_REST_Request $request ) {
	return wpmc_with_turnau(
		static function () use ( $request ) {
			Turnau\Recipes::delete( sanitize_key( $request['id'] ) );
			return array( 'deleted' => true );
		}
	);
}

function wpmc_turnau_resume() {
	return wpmc_with_turnau(
		static function () {
			Turnau\Queue::resume();
			return array( 'resumed' => true );
		}
	);
}

function wpmc_turnau_log( WP_REST_Request $request ) {
	return wpmc_with_turnau(
		static function () use ( $request ) {
			$list = Turnau\Logger::page( $request['level'], $request['page'], WPMC_LOG_PER_PAGE );
			return array(
				'total'   => $list['total'],
				'page'    => $list['page'],
				'pages'   => $list['pages'],
				'entries' => array_map(
					static function ( $row ) {
						return wpmc_log_entry( $row, $row['keyword'], $row['details'] );
					},
					$list['rows']
				),
			);
		}
	);
}

/** Turnau and Shortsmith store their logs almost alike. */
function wpmc_log_entry( array $row, $subject, $details ) {
	$data = json_decode( (string) $details, true );
	return array(
		'id'      => (int) $row['id'],
		'time'    => gmdate( 'c', strtotime( $row['created_at'] . ' UTC' ) ),
		'level'   => $row['level'],
		'message' => (string) $row['message'],
		'subject' => (string) $subject,
		'details' => $data ? wp_json_encode( $data, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES ) : '',
	);
}

function wpmc_turnau_clear_log() {
	return wpmc_with_turnau(
		static function () {
			Turnau\Logger::prune( 0 );
			return array( 'cleared' => true );
		}
	);
}
