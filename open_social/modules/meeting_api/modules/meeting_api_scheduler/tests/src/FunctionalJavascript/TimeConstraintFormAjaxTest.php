<?php

declare(strict_types=1);

namespace Drupal\Tests\meeting_api_scheduler\FunctionalJavascript;

use Drupal\FunctionalJavascriptTests\WebDriverTestBase;
use Drupal\meeting_api\Entity\Server;
use Drupal\Tests\meeting_api\Traits\AssertOptionsTrait;

/**
 * Tests JavaScript functionality in time constraint entity form.
 *
 * In particular, this tests how the sub-form for plugin configuration is
 * replaced when a different plugin is chosen.
 *
 * @group meeting_api_scheduler
 */
class TimeConstraintFormAjaxTest extends WebDriverTestBase {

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
  ];

  /**
   * Test the backend server configuration.
   */
  public function testPluginConfiguration(): void {
    $assert_session = $this->assertSession();
    $user = $this->createUser([
      'access administration pages',
      'administer meeting_api_time_constraint',
      'administer site configuration',
      'view the administration theme',
    ]);
    $this->drupalLogin($user);

    Server::create([
      'id' => 'foo_server',
      'label' => 'Foo server',
      'backend' => 'foo',
    ])->save();

    $this->drupalGet('admin/config/services/meeting-api-time-constraint/add');
    $this->assertSelectOptions([
      '- Select -' => '- Select -',
      'simple_plugin' => 'Simple plugin',
      'another_simple_plugin' => 'Another simple plugin',
      'simple_no_forms' => 'Simple plugin without forms',
      'server_capacity' => 'Server capacity',
    ], 'Plugin');
    $this->assertFalse($assert_session->buttonExists('Change plugin')->isVisible());

    // The backend settings subform appears, with default values.
    $assert_session->selectExists('Plugin')->selectOption('Simple plugin');
    $assert_session->assertWaitOnAjaxRequest();
    $assert_session->elementExists('css', 'details#meeting-api-plugin-config-wrapper');
    $assert_session->pageTextContains('Configure Simple plugin plugin');
    $mode_fieldset = $assert_session->elementExists('named', ['fieldset', 'Mode']);
    $this->assertRadiosOptions($mode_fieldset, ['One', 'Two', 'Three']);
    $this->assertTrue($mode_fieldset->find('named', ['radio', 'One'])->isChecked());
    $assert_session->fieldValueEquals('Ignore this field', '');

    // Switching the backend resets the backend configuration.
    $assert_session->fieldExists('Ignore this field')->setValue('Hmpf!');
    $assert_session->selectExists('Plugin')->selectOption('Another simple plugin');
    $assert_session->assertWaitOnAjaxRequest();
    $assert_session->pageTextContains('Configure Another simple plugin plugin');
    $assert_session->fieldValueEquals('URL', '');
    $assert_session->fieldNotExists('Ignore this field');
    $assert_session->elementNotExists('named', ['fieldset', 'Mode']);
    $assert_session->selectExists('Plugin')->selectOption('Simple plugin');
    $assert_session->assertWaitOnAjaxRequest();
    $assert_session->pageTextContains('Configure Simple plugin plugin');
    $assert_session->fieldValueEquals('Ignore this field', '');
  }

}
