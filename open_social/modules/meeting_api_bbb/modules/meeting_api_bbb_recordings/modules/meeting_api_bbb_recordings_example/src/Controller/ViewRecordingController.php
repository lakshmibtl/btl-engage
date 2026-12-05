<?php

declare(strict_types=1);

namespace Drupal\meeting_api_bbb_recordings_example\Controller;

use BigBlueButton\Core\Record;
use BigBlueButton\Parameters\GetRecordingsParameters;
use Drupal\Core\DependencyInjection\AutowireTrait;
use Drupal\Core\DependencyInjection\ContainerInjectionInterface;
use Drupal\Component\Utility\UrlHelper;
use Drupal\Core\Entity\EntityTypeManagerInterface;
use Drupal\Core\Logger\LoggerChannelFactoryInterface;
use Drupal\Core\Logger\LoggerChannelInterface;
use Drupal\Core\Routing\TrustedRedirectResponse;
use Drupal\Core\Utility\Error;
use Drupal\meeting_api\BackendPluginManager;
use Drupal\meeting_api\MeetingEntityInterface;
use Drupal\meeting_api\ServerInterface;
use Drupal\meeting_api_bbb\Plugin\MeetingApiBackend\BigBlueButton;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

/**
 * Controller that redirects to the video playback URL of a recording.
 */
final class ViewRecordingController implements ContainerInjectionInterface {

  use AutowireTrait;

  /**
   * The logger channel.
   *
   * @var \Drupal\Core\Logger\LoggerChannelInterface
   */
  private readonly LoggerChannelInterface $logger;

  public function __construct(
    protected readonly EntityTypeManagerInterface $entityTypeManager,
    protected readonly BackendPluginManager $backendPluginManager,
    LoggerChannelFactoryInterface $loggerFactory,
  ) {
    $this->logger = $loggerFactory->get('meeting_api_bbb_recordings');
  }

  /**
   * Redirects to the video playback URL.
   *
   * @param \Drupal\meeting_api\MeetingEntityInterface $meeting_api_meeting
   *   The meeting entity.
   *
   * @return \Drupal\Core\Routing\TrustedRedirectResponse
   *   A redirect response to the video playback URL.
   *
   * @throws \Symfony\Component\HttpKernel\Exception\NotFoundHttpException
   *   When the meeting has no recording or no video format is available.
   */
  public function viewRecording(MeetingEntityInterface $meeting_api_meeting): TrustedRedirectResponse {
    if ($meeting_api_meeting->bundle() !== 'bbb_example') {
      throw new NotFoundHttpException();
    }

    $record_id = $meeting_api_meeting->get('field_recording_id')->value;
    if (empty($record_id)) {
      throw new NotFoundHttpException();
    }

    $server_id = $meeting_api_meeting->getServerId();
    $server = $this->entityTypeManager->getStorage('meeting_api_server')->load($server_id);
    if (!$server instanceof ServerInterface) {
      throw new NotFoundHttpException();
    }

    $backend = $this->backendPluginManager->createInstance($server->get('backend'), $server->get('backend_config'));
    if (!$backend instanceof BigBlueButton) {
      throw new NotFoundHttpException();
    }
    $client = $backend->getClient();

    // Pass the specific record ID to the request.
    $params = new GetRecordingsParameters();
    $params->setRecordId($record_id);

    try {
      $response = $client->getRecordings($params);
    }
    catch (\Exception $exception) {
      Error::logException($this->logger, $exception);
      throw new NotFoundHttpException();
    }

    // We asked for a specific record, so at least one should be available.
    $record = $response->getRecords()[0] ?? NULL;
    if (!$record instanceof Record) {
      throw new NotFoundHttpException();
    }

    // Adapt the following code based on your business logic.
    // Here, we search for the first format of type "video" with a valid URL.
    foreach ($record->getFormats() as $format) {
      if ($format->getType() !== 'video') {
        continue;
      }

      $url = $format->getUrl();
      if (!UrlHelper::isValid($url, TRUE)) {
        $this->logger->error('Invalid playback URL returned by BBB for recording %record_id: %url', [
          '%record_id' => $record_id,
          '%url' => $url,
        ]);
        throw new NotFoundHttpException();
      }

      // @todo Validate that the URL belongs to the expected BBB server.
      $redirect = new TrustedRedirectResponse($url);
      // In this example, we assume we have protected recordings active.
      // When a protected recording is returned, its URL contains a unique
      // one time token that will be consumed upon usage. So we should never
      // cache this redirect, and each call to this route should return a fresh
      // result.
      $redirect->getCacheableMetadata()->setCacheMaxAge(0);

      return $redirect;
    }

    throw new NotFoundHttpException();
  }

}
