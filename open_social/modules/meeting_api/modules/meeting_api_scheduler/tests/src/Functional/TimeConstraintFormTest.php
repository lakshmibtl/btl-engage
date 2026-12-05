<?php

declare(strict_types=1);

namespace Drupal\Tests\meeting_api_scheduler\Functional;

use Drupal\Core\Url;
use Drupal\meeting_api\Entity\Server;
use Drupal\meeting_api_scheduler\Entity\TimeConstraint;
use Drupal\Tests\BrowserTestBase;
use Drupal\Tests\meeting_api\Traits\AssertOptionsTrait;

/**
 * Tests time constraint entity form.
 *
 * @group meeting_api_scheduler
 */
class TimeConstraintFormTest extends BrowserTestBase {

  use AssertOptionsTrait;

  /**
   * {@inheritdoc}
   */
  protected $defaultTheme = 'stark';

  /**
   * {@inheritdoc}
   */
  protected static $modules = [
    'meeting_api_scheduler_test',
    'meeting_api_test',
    'block',
  ];

  /**
   * {@inheritdoc}
   */
  protected function setUp(): void {
    parent::setUp();

    $this->drupalPlaceBlock('local_actions_block');
  }

  /**
   * Tests access to the time constraint form.
   */
  public function testAccess(): void {
    Server::create([
      'id' => 'foo_server',
      'label' => 'Foo server',
      'uuid' => '1234',
      'backend' => 'foo',
    ])->save();

    TimeConstraint::create([
      'id' => 'foo_constraint',
      'label' => 'Foo constraint',
      'uuid' => '12345',
      'server_id' => 'foo_server',
      'plugin_id' => 'simple_plugin',
    ])->save();

    $routes = [
      'entity.meeting_api_time_constraint.collection' => [],
      'entity.meeting_api_time_constraint.add_form' => [],
      'entity.meeting_api_time_constraint.edit_form' => ['meeting_api_time_constraint' => 'foo_constraint'],
      'entity.meeting_api_time_constraint.delete_form' => ['meeting_api_time_constraint' => 'foo_constraint'],
    ];

    // Users without permission and with permission.
    $user = $this->createUser();
    $authorized_user = $this->createUser([
      'administer meeting_api_time_constraint',
    ]);

    foreach ($routes as $route_name => $route_params) {
      $url = Url::fromRoute($route_name, $route_params);
      $this->assertFalse(
        $url->access($user),
        sprintf('Failed on %s route for user without permissions.', $route_name),
      );
      $this->assertTrue(
        $url->access($authorized_user),
        sprintf('Failed on %s route for user with permissions.', $route_name),
      );
    }
  }

  /**
   * Tests CRUD operations on the time constraint.
   */
  public function testCrudOperations(): void {
    $assert_session = $this->assertSession();
    $user = $this->createUser([
      'access administration pages',
      'administer meeting_api_time_constraint',
      'administer site configuration',
      'view the administration theme',
    ]);
    $this->drupalLogin($user);

    // Create a time constraint.
    $this->drupalGet('admin/config');
    $this->clickLink('Meeting API time constraints');
    $assert_session->pageTextContains('Time constraint configuration');
    $assert_session->pageTextContains('There are no time constraints yet.');
    $constraint_storage = \Drupal::entityTypeManager()->getStorage('meeting_api_time_constraint');
    $this->assertCount(0, $constraint_storage->loadMultiple());

    // We need to have at least a server.
    $this->clickLink('Add time constraint');
    $assert_session->pageTextContains('There are no meeting servers available. Please create one.');
    Server::create([
      'id' => 'foo_server',
      'label' => 'Foo server',
      'backend' => 'foo',
    ])->save();

    // Try to save without data to trigger required fields errors.
    $this->drupalGet('admin/config/services/meeting-api-time-constraint/add');
    $assert_session->fieldValueEquals('Label', '');
    $assert_session->fieldValueEquals('Machine-readable name', '');
    $assert_session->checkboxChecked('Enabled');
    $assert_session->fieldValueEquals('Description', '');
    $assert_session->elementNotExists('css', 'details#meeting-api-plugin-config-wrapper');
    $this->assertSelectOptions([
      '- Select -' => '- Select -',
      'simple_plugin' => 'Simple plugin',
      'another_simple_plugin' => 'Another simple plugin',
      'simple_no_forms' => 'Simple plugin without forms',
      'server_capacity' => 'Server capacity',
    ], 'Plugin');
    $this->assertSelectOptions([
      '- Select -' => '- Select -',
      'foo_server' => 'Foo server',
    ], 'Server');
    $assert_session->buttonExists('Save')->click();
    $assert_session->statusMessageContains('Label field is required.', 'error');
    $assert_session->statusMessageContains('Machine-readable name field is required.', 'error');
    $assert_session->statusMessageContains('Server field is required.', 'error');
    $assert_session->statusMessageContains('Plugin field is required.', 'error');

    // Set values for the constraint.
    $assert_session->fieldExists('Label')->setValue('Foo constraint');
    $assert_session->fieldExists('Machine-readable name')->setValue('foo_constraint');
    $assert_session->fieldExists('Enabled')->uncheck();
    $assert_session->fieldExists('Description')->setValue('Detailed description about the constraint.');
    $assert_session->selectExists('Server')->selectOption('Foo server');
    $assert_session->selectExists('Plugin')->selectOption('Simple plugin');
    $assert_session->buttonExists('Save')->press();
    $assert_session->statusMessageContains('You must configure the selected plugin. Please press the "Change plugin" button.', 'error');

    // Plugin sub-form fields will trigger errors too.
    $assert_session->buttonExists('Change plugin')->press();
    $assert_session->elementExists('css', 'details#meeting-api-plugin-config-wrapper');
    $assert_session->pageTextContains('Configure Simple plugin plugin');
    $mode_fieldset = $assert_session->elementExists('named', ['fieldset', 'Mode']);
    $this->assertRadiosOptions($mode_fieldset, ['One', 'Two', 'Three']);
    $this->assertTrue($mode_fieldset->find('named', ['radio', 'One'])->isChecked());
    $assert_session->fieldExists('Ignore this field')->setValue('Hmpf!');
    $assert_session->buttonExists('Save')->press();
    $assert_session->statusMessageContains('Ignore field should be kept empty.', 'error');

    // Values are kept if the user tries to change the plugin without selecting
    // a different one.
    $assert_session->buttonExists('Change plugin')->press();
    $this->assertTrue($mode_fieldset->find('named', ['radio', 'One'])->isChecked());
    $assert_session->fieldValueEquals('Ignore this field', 'Hmpf!');

    // Create the time constraint.
    $assert_session->fieldExists('Ignore this field')->setValue('');
    $assert_session->buttonExists('Save')->press();
    $assert_session->statusMessageContains('Created new time constraint Foo constraint.', 'status');

    $constraints = $constraint_storage->loadMultiple();
    $this->assertCount(1, $constraints);
    /** @var \Drupal\meeting_api_scheduler\Entity\TimeConstraint $constraint */
    $constraint = current($constraints);
    $constraint_values = array_diff_key($constraint->toArray(), array_flip(['uuid', 'langcode', 'dependencies']));
    $this->assertEquals(
      [
        'id' => 'foo_constraint',
        'label' => 'Foo constraint',
        'description' => 'Detailed description about the constraint.',
        'server_id' => 'foo_server',
        'plugin_id' => 'simple_plugin',
        'plugin_config' => [
          'mode' => 'one',
        ],
        'status' => FALSE,
      ],
      $constraint_values
    );

    Server::create([
      'id' => 'bar_server',
      'label' => 'Bar server',
      'backend' => 'bar',
    ])->save();

    // Edit the time constraint.
    $this->drupalGet('admin/config/services/meeting-api-time-constraint/foo_constraint');
    $this->assertSelectOptions([
      'bar_server' => 'Bar server',
      'foo_server' => 'Foo server',
    ], 'Server');
    $assert_session->fieldValueEquals('Label', 'Foo constraint');
    $assert_session->fieldValueEquals('Machine-readable name', 'foo_constraint');
    $assert_session->checkboxNotChecked('Enabled');
    $assert_session->fieldValueEquals('Description', 'Detailed description about the constraint.');
    $assert_session->fieldValueEquals('Server', 'foo_server');

    $assert_session->selectExists('Server')->selectOption('Bar server');
    $assert_session->fieldExists('Label')->setValue('Updated foo constraint');
    $assert_session->selectExists('Plugin')->selectOption('Simple plugin without forms');
    $assert_session->buttonExists('Change plugin')->press();
    $assert_session->elementNotExists('css', 'details#meeting-api-plugin-config-wrapper');
    $assert_session->buttonExists('Save')->press();
    $assert_session->statusMessageContains('Updated time constraint Updated foo constraint.', 'status');

    $constraints = $constraint_storage->loadMultiple();
    $this->assertCount(1, $constraints);
    /** @var \Drupal\meeting_api_scheduler\Entity\TimeConstraint $constraint */
    $constraint = current($constraints);
    $constraint_values = array_diff_key($constraint->toArray(), array_flip(['uuid', 'langcode', 'dependencies']));
    $this->assertEquals(
      [
        'id' => 'foo_constraint',
        'label' => 'Updated foo constraint',
        'description' => 'Detailed description about the constraint.',
        'server_id' => 'bar_server',
        'plugin_id' => 'simple_no_forms',
        'plugin_config' => [],
        'status' => FALSE,
      ],
      $constraint_values
    );

    // Delete time constraint.
    $this->drupalGet('admin/config/services/meeting-api-time-constraint/foo_constraint/delete');
    $assert_session->pageTextContains('Are you sure you want to delete the time constraint Updated foo constraint?');
    $assert_session->buttonExists('Delete')->press();

    $this->drupalGet('admin/config/services/meeting-api-time-constraint');
    $assert_session->pageTextContains('There are no time constraints yet.');
    $this->assertCount(0, $constraint_storage->loadMultiple());
  }

}
