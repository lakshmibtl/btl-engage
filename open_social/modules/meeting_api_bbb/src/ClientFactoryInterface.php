<?php

declare(strict_types=1);

namespace Drupal\meeting_api_bbb;

use BigBlueButton\Enum\HashingAlgorithm;

/**
 * Client factory interface for creating BBB clients.
 */
interface ClientFactoryInterface {

  /**
   * Returns a new instance of a BBB client.
   *
   * @param string $url
   *   The URL of the server.
   * @param string $secret
   *   The secret used in requests.
   * @param array $config
   *   The config for the HTTP client.
   * @param string $algorithm
   *   The hashing algorithm to use. Defaults to sha256.
   *
   * @return \Drupal\meeting_api_bbb\BigBlueButtonClient
   *   The BigBlueButton client.
   */
  public function createClient(string $url, string $secret, array $config = [], string $algorithm = HashingAlgorithm::SHA_256): BigBlueButtonClient;

}
