<?php

declare(strict_types=1);

namespace Drupal\Tests\meeting_api_bbb\Kernel;

use BigBlueButton\Enum\HashingAlgorithm;
use Drupal\KernelTests\KernelTestBase;
use Drupal\key\Entity\Key;
use Drupal\meeting_api\BackendPluginManager;
use Drupal\meeting_api\Contract\Backend\BackendWithClientInterface;
use Drupal\meeting_api\Exception\ConfigurationException;
use Drupal\meeting_api_bbb\BigBlueButtonClient;

/**
 * Tests the BackendWithClientInterface implementation.
 *
 * @group meeting_api_bbb
 */
class BackendWithClientTest extends KernelTestBase {

  /**
   * {@inheritdoc}
   */
  protected static $modules = [
    'key',
    'meeting_api',
    'meeting_api_bbb',
  ];

  /**
   * Tests the getClient() method.
   */
  public function testGetClient(): void {
    $key = Key::create(['id' => 'bbb_test_key_id']);
    $key->setKeyValue('1234');
    $key->save();

    $backend = $this->createBackend('bbb_test_key_id');
    $client = $backend->getClient();

    $this->assertInstanceOf(BigBlueButtonClient::class, $client);
    // The method getHashingAlgorithm() expects a value, which is completely
    // unused.
    $this->assertSame(HashingAlgorithm::SHA_256, $client->getHashingAlgorithm(''));
    // The checksum depends on the key used and algorithm used.
    $this->assertSame(
      'https://bigbluebuttonserver.com/api/getMeetings?&checksum=f29d13964110df1f07ff987ae6ce4d082b98df67c2ce6ed80607ad658c7f48c7',
      $client->getUrlBuilder()->getMeetingsUrl(),
    );

    // Check that a new instance is returned on each call.
    $this->assertNotSame($backend->getClient(), $backend->getClient());

    // Change the values in the backend.
    $key = Key::create(['id' => 'second_key']);
    $key->setKeyValue('abcd');
    $key->save();
    $backend->setConfiguration([
      'url' => 'https://www.example.com',
      'key' => 'second_key',
      'algorithm' => HashingAlgorithm::SHA_512,
    ] + $backend->getConfiguration());

    // The new client instance should have the new values.
    $client = $backend->getClient();
    $this->assertSame(HashingAlgorithm::SHA_512, $client->getHashingAlgorithm(''));
    // The checksum depends on the key used and algorithm used.
    $this->assertSame(
      'https://www.example.com/api/getMeetings?&checksum=869c5b1887cc514f783325254a49876bab7a07ed3bbf06f21007b724da50cb5881a81d6f4f01b4fa53d5e1cbfe19a68ccb606fb95bc35480c60cd018a42760b7',
      $client->getUrlBuilder()->getMeetingsUrl(),
    );
  }

  /**
   * Tests than an exception is thrown when the key is missing.
   */
  public function testGetClientMissingKey(): void {
    $backend = $this->createBackend('missing_key');

    $this->expectException(ConfigurationException::class);
    $this->expectExceptionMessage('The configured key "missing_key" is not available.');

    $backend->getClient();
  }

  /**
   * Returns a BBB backend plugin instance configured with the given key.
   *
   * @param string $key_id
   *   The key ID to use in the backend configuration.
   *
   * @return \Drupal\meeting_api\Contract\Backend\BackendWithClientInterface
   *   The backend plugin instance.
   */
  protected function createBackend(string $key_id): BackendWithClientInterface {
    return \Drupal::service(BackendPluginManager::class)->createInstance(
      'bigbluebutton',
      [
        'url' => 'https://bigbluebuttonserver.com',
        'key' => $key_id,
        'algorithm' => HashingAlgorithm::SHA_256,
      ],
    );
  }

}
