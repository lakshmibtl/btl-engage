<?php

declare(strict_types=1);

namespace Drupal\meeting_api_bbb_test\Plugin\ServiceMock;

use Drupal\Core\Plugin\PluginBase;
use Drupal\Core\StringTranslation\TranslatableMarkup;
use Drupal\http_request_mock\Attribute\ServiceMock;
use Drupal\http_request_mock\ServiceMockPluginInterface;
use GuzzleHttp\Psr7\Response;
use Psr\Http\Message\RequestInterface;
use Psr\Http\Message\ResponseInterface;

/**
 * Intercepts any HTTP request made to unreachable-bbb-server.com.
 */
#[ServiceMock(
  id: 'bigbluebutton_unreachable_server',
  label: new TranslatableMarkup('BigBlueButton Unreachable Server'),
  weight: 0,
)]
class BigBlueButtonUnreachableServerPlugin extends PluginBase implements ServiceMockPluginInterface {

  /**
   * {@inheritdoc}
   */
  public function applies(RequestInterface $request, array $options): bool {
    return $request->getUri()->getHost() === 'unreachable-bbb-server.com';
  }

  /**
   * {@inheritdoc}
   */
  public function getResponse(RequestInterface $request, array $options): ResponseInterface {
    return new Response(400);
  }

}
