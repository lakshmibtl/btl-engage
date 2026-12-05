<?php

declare(strict_types=1);

namespace Drupal\meeting_api_bbb;

use BigBlueButton\Enum\HashingAlgorithm;
use Drupal\Core\Http\ClientFactory as HttpClientFactory;

/**
 * Helper class to construct a BigBlueButtonClient specific config.
 */
class ClientFactory implements ClientFactoryInterface {

  public function __construct(
    protected HttpClientFactory $httpClientFactory,
  ) {}

  /**
   * {@inheritdoc}
   */
  public function createClient(string $url, string $secret, array $config = [], string $algorithm = HashingAlgorithm::SHA_256): BigBlueButtonClient {
    $http_client = $this->httpClientFactory->fromOptions($config);

    $client = new BigBlueButtonClient($url, $secret, $http_client);
    $client->setHashingAlgorithm($algorithm);

    return $client;
  }

}
