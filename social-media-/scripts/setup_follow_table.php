<?php
/**
 * setup_follow_table.php
 *
 * Run this ONCE from the Drupal web root to create the user_follows table
 * used by follow_proxy.php as a fallback when the Flag module has no
 * "follow_user" flag.
 *
 * Usage:  php setup_follow_table.php       (from Drupal web root)
 *   or:   visit in browser once
 */

require_once __DIR__ . '/../openserver_bootstrap.php';

openserver_cors('*');
openserver_boot();

try {
    $db = \Drupal::database();

    if (!$db->schema()->tableExists('user_follows')) {
        $schema = $db->schema();
        $schema->addField('user_follows', 'id', [
            'type'       => 'serial',
            'not null'   => TRUE,
            'description' => 'Primary key.',
        ]);
        $schema->addPrimaryKey('user_follows', ['id']);
        $schema->addField('user_follows', 'follower_uid', [
            'type'   => 'int',
            'not null' => TRUE,
            'default'  => 0,
        ]);
        $schema->addField('user_follows', 'follower_uuid', [
            'type'   => 'varchar',
            'length' => 128,
            'not null' => TRUE,
            'default'  => '',
        ]);
        $schema->addField('user_follows', 'follower_name', [
            'type'   => 'varchar',
            'length' => 255,
            'not null' => TRUE,
            'default'  => '',
        ]);
        $schema->addField('user_follows', 'target_uid', [
            'type'   => 'int',
            'not null' => TRUE,
            'default'  => 0,
        ]);
        $schema->addField('user_follows', 'target_uuid', [
            'type'   => 'varchar',
            'length' => 128,
            'not null' => TRUE,
            'default'  => '',
        ]);
        $schema->addField('user_follows', 'target_name', [
            'type'   => 'varchar',
            'length' => 255,
            'not null' => TRUE,
            'default'  => '',
        ]);
        $schema->addField('user_follows', 'created', [
            'type'   => 'int',
            'not null' => TRUE,
            'default'  => 0,
        ]);
        $schema->addIndex('user_follows', ['follower_uid'], ['target_uid']);
        $schema->addIndex('user_follows', ['target_uid'], ['follower_uid']);

        openserver_json(['success' => TRUE, 'message' => 'user_follows table created successfully.']);
    } else {
        openserver_json(['success' => TRUE, 'message' => 'user_follows table already exists.']);
    }
}
catch (\Throwable $e) {
    openserver_json(['error' => $e->getMessage()], 500);
}
