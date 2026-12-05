<?php

declare(strict_types=1);

namespace Drupal\Tests\meeting_api_bbb\Functional;

use BigBlueButton\Enum\HashingAlgorithm;
use Drupal\key\Entity\Key;
use Drupal\Tests\BrowserTestBase;
use Drupal\Tests\meeting_api\Traits\AssertOptionsTrait;
use Drupal\user\UserInterface;

/**
 * Tests backend management.
 *
 * @group meeting_api_bbb
 */
class BackendManagementTest extends BrowserTestBase {

  use AssertOptionsTrait;

  /**
   * A user account that can configure backend plugins.
   *
   * @var \Drupal\user\UserInterface
   */
  protected readonly UserInterface $user;

  /**
   * {@inheritdoc}
   */
  protected $defaultTheme = 'stark';

  /**
   * {@inheritdoc}
   */
  protected static $modules = [
    'meeting_api_bbb',
    'meeting_api_bbb_test',
  ];

  /**
   * {@inheritdoc}
   */
  protected function setUp(): void {
    parent::setUp();

    $this->user = $this->createUser([
      'access administration pages',
      'administer meeting_api_server',
      'administer site configuration',
      'view the administration theme',
    ]);
  }

  /**
   * Tests the backend form.
   */
  public function testBackendForm(): void {
    $this->drupalLogin($this->user);

    Key::create([
      'id' => 'bbb_test_key_id',
      'label' => 'BigBlueButton test key',
      'key_type' => 'authentication',
      'key_provider' => 'config',
    ])->save();

    Key::create([
      'id' => 'other_test_key_id',
      'label' => 'Other test key',
      'key_type' => 'encryption',
      'key_provider' => 'config',
    ])->save();

    // Select BBB as backend and try to save to trigger required fields errors.
    $this->drupalGet('admin/config/services/meeting-api-server/add');
    $assert_session = $this->assertSession();
    $assert_session->fieldExists('Label')->setValue('BigBlueButton Server');
    $assert_session->fieldExists('Machine-readable name')->setValue('bbb_server');
    $assert_session->fieldExists('Backend')->selectOption('BigBlueButton');
    $assert_session->buttonExists('Change backend')->press();
    $this->assertSelectOptions([
      '- Select a key -' => '- Select a key -',
      'bbb_test_key_id' => 'BigBlueButton test key',
    ], 'Key');

    $algorithms = array_diff(HashingAlgorithm::getValues(), [HashingAlgorithm::SHA_1]);
    $this->assertSelectOptions(
      array_combine($algorithms, $algorithms),
      'Hashing algorithm',
    );
    // SHA256 is selected by default.
    $this->assertEquals(HashingAlgorithm::SHA_256, $assert_session->selectExists('Hashing algorithm')->getValue());
    $assert_session->buttonExists('Save')->press();
    $assert_session->statusMessageContains('Server URL field is required.', 'error');
    $assert_session->statusMessageContains('Key field is required.', 'error');

    // Set values for the backend.
    $assert_session->fieldExists('Server URL')->setValue('https://bigbluebuttonserver.com');
    $assert_session->selectExists('Key')->selectOption('BigBlueButton test key');
    $assert_session->selectExists('Hashing algorithm')->selectOption(HashingAlgorithm::SHA_512);
    $assert_session->buttonExists('Save')->press();
    $assert_session->statusMessageContains('Created new server BigBlueButton Server.', 'status');

    // Values are updated.
    $this->drupalGet('admin/config/services/meeting-api-server/bbb_server');
    $assert_session->fieldValueEquals('Server URL', 'https://bigbluebuttonserver.com');
    $assert_session->fieldValueEquals('Key', 'bbb_test_key_id');
    $assert_session->fieldValueEquals('Hashing algorithm', HashingAlgorithm::SHA_512);

    // Set incorrect values to trigger field validation errors.
    $assert_session->fieldExists('Server URL')->setValue('bigbluebuttonserver.com');
    $assert_session->buttonExists('Save')->press();
    $assert_session->statusMessageContains('The URL bigbluebuttonserver.com is not valid.', 'error');
  }

  /**
   * Tests the connection test button.
   */
  public function testConnectionTestButton(): void {
    $key = Key::create([
      'id' => 'bbb_test_key_id',
      'label' => 'BigBlueButton test key',
      'key_type' => 'authentication',
      'key_provider' => 'config',
    ]);
    $key->setKeyValue('1234');
    $key->save();

    $wrong_key = Key::create([
      'id' => 'bbb_wrong_key_id',
      'label' => 'BigBlueButton wrong key',
      'key_type' => 'authentication',
      'key_provider' => 'config',
    ]);
    $wrong_key->setKeyValue('wrong_secret');
    $wrong_key->save();

    $this->drupalLogin($this->user);
    $this->drupalGet('admin/config/services/meeting-api-server/add');
    $assert_session = $this->assertSession();
    $assert_session->fieldExists('Backend')->selectOption('BigBlueButton');
    $assert_session->buttonExists('Change backend')->press();

    // Validation errors are scoped to the backend configuration fields only.
    $assert_session->buttonExists('Test connection')->press();
    $assert_session->statusMessageContains('Server URL field is required.', 'error');
    $assert_session->statusMessageContains('Key field is required.', 'error');
    $assert_session->pageTextNotContains('Label field is required.');
    $assert_session->pageTextNotContains('Machine-readable name field is required.');

    // An exception is thrown when the server is unreachable.
    $assert_session->fieldExists('Server URL')->setValue('https://unreachable-bbb-server.com');
    $assert_session->selectExists('Key')->selectOption('BigBlueButton test key');
    $assert_session->buttonExists('Test connection')->press();
    $assert_session->statusMessageContains('Connection to the server failed: Client error: `GET https://unreachable-bbb-server.com/api/getMeetings?&checksum=f29d13964110df1f07ff987ae6ce4d082b98df67c2ce6ed80607ad658c7f48c7` resulted in a `400 Bad Request` response.', 'error');

    // An error is shown when using invalid credentials.
    $assert_session->fieldExists('Server URL')->setValue('https://bigbluebuttonserver.com');
    $assert_session->selectExists('Key')->selectOption('BigBlueButton wrong key');
    $assert_session->buttonExists('Test connection')->press();
    $assert_session->statusMessageContains('Connection to the server failed: You did not pass the checksum security check.', 'error');

    // A success message is shown when the connection is valid.
    $assert_session->selectExists('Key')->selectOption('BigBlueButton test key');
    $assert_session->buttonExists('Test connection')->press();
    $assert_session->statusMessageContains('Connection to the server was successful.', 'status');
    $assert_session->statusMessageNotExists('error');
  }

}
