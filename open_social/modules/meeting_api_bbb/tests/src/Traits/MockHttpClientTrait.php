<?php

declare(strict_types=1);

namespace Drupal\Tests\meeting_api_bbb\Traits;

use Drupal\Core\Http\ClientFactory;
use Drupal\Tests\meeting_api_bbb\Constraint\IsSameUrl;
use GuzzleHttp\Client;
use GuzzleHttp\Psr7\Response;
use Psr\Http\Message\ResponseInterface;

/**
 * Trait to mock the HTTP client.
 *
 * Use only with Kernel tests.
 */
trait MockHttpClientTrait {

  /**
   * Mocks the HTTP client factory and related services to return a response.
   *
   * @param string $expected_url
   *   The expected URL to be used in the single GET request expected.
   * @param \Psr\Http\Message\ResponseInterface $response
   *   The response that should be returned.
   *
   * @throws \PHPUnit\Framework\MockObject\Exception
   */
  protected function mockHttpClientFactory(string $expected_url, ResponseInterface $response): void {
    // Only the "request" method should be called once, using GET as method.
    $client = $this->getMockBuilder(Client::class)
      ->disableOriginalConstructor()
      ->disableOriginalClone()
      ->onlyMethods(['request'])
      ->getMock();
    $client
      ->expects($this->once())
      ->method('request')
      ->with(
        $this->equalTo('GET'),
        new IsSameUrl($expected_url),
        $this->anything(),
      )
      ->willReturn($response);

    $client_factory = $this->createMock(ClientFactory::class);
    $client_factory
      ->expects($this->atLeastOnce())
      ->method('fromOptions')
      ->willReturn($client);

    $this->container->get('kernel')->rebuildContainer();
    $this->container = $this->container->get('kernel')->getContainer();
    \Drupal::setContainer($this->container);

    $this->container->set(ClientFactory::class, $client_factory);
    $this->container->set('http_client_factory', $client_factory);
  }

  /**
   * Creates a response object given a fixtures file.
   *
   * @param string $filename
   *   The filename, without extension, contained in the fixtures folder.
   * @param int $status_code
   *   The response code. Defaults to 200.
   *
   * @return \Psr\Http\Message\ResponseInterface
   *   The response object.
   */
  public static function createTestResponseFromFile(string $filename, int $status_code = 200): ResponseInterface {
    $file_path = dirname(__DIR__, 2) . '/fixtures/' . $filename . '.xml';

    if (!file_exists($file_path)) {
      throw new \Exception('File not found: ' . $file_path);
    }

    return new Response($status_code, body: file_get_contents($file_path));
  }

}
