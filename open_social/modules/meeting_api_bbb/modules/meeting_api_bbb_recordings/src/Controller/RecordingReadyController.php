<?php

declare(strict_types=1);

namespace Drupal\meeting_api_bbb_recordings\Controller;

use Drupal\Core\DependencyInjection\AutowireTrait;
use Drupal\Core\DependencyInjection\ContainerInjectionInterface;
use Drupal\Core\Entity\EntityRepositoryInterface;
use Drupal\Core\Entity\EntityTypeManagerInterface;
use Drupal\Core\Logger\LoggerChannelFactoryInterface;
use Drupal\key\KeyInterface;
use Drupal\key\KeyRepositoryInterface;
use Drupal\meeting_api\MeetingEntityInterface;
use Drupal\meeting_api\ServerInterface;
use Drupal\meeting_api_bbb_recordings\Event\RecordingReadyEvent;
use Firebase\JWT\JWT;
use Firebase\JWT\Key;
use Psr\EventDispatcher\EventDispatcherInterface;
use Symfony\Component\DependencyInjection\Attribute\Autowire;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Controller to receive notifications from BBB when a recording is ready.
 */
final class RecordingReadyController implements ContainerInjectionInterface {

  use AutowireTrait;

  public function __construct(
    protected readonly EntityTypeManagerInterface $entityTypeManager,
    protected readonly EntityRepositoryInterface $entityRepository,
    #[Autowire(service: 'key.repository')]
    protected readonly KeyRepositoryInterface $keyRepository,
    protected readonly EventDispatcherInterface $eventDispatcher,
    protected readonly LoggerChannelFactoryInterface $loggerFactory,
  ) {}

  /**
   * Handles the "recording ready" callback from BBB.
   *
   * Response codes respect the documentation for recording-ready callbacks
   * of BBB.
   *
   * @param string $uuid
   *   The UUID of the meeting entity.
   * @param \Symfony\Component\HttpFoundation\Request $request
   *   The request.
   *
   * @return \Symfony\Component\HttpFoundation\Response
   *   A response.
   */
  public function response(string $uuid, Request $request): Response {
    $logger = $this->loggerFactory->get('meeting_api_bbb_recordings');

    $meeting = $this->entityRepository->loadEntityByUuid('meeting_api_meeting', $uuid);
    if (!$meeting instanceof MeetingEntityInterface) {
      $logger->notice('Callback received, but meeting with UUID @uuid not found.', [
        '@uuid' => $uuid,
      ]);
      return $this->getJsonResponseWithMessage(410, 'Meeting not found.');
    }

    $server = $this->entityTypeManager
      ->getStorage('meeting_api_server')
      ->load($meeting->getServerId());
    if (!$server instanceof ServerInterface || $server->get('backend') !== 'bigbluebutton') {
      $logger->notice('Callback received for meeting @uuid, but invalid server backend: %type.', [
        '@uuid' => $uuid,
        '%type' => $server?->get('backend') ?? 'server not found',
      ]);
      return $this->getJsonResponseWithMessage(400, 'Invalid meeting backend.');
    }

    $backend_config = $server->get('backend_config');
    $key = $this->keyRepository->getKey($backend_config['key']);
    assert($key instanceof KeyInterface);

    $jwt_algorithm = $this->mapToJwtAlgorithm($backend_config['algorithm'] ?? NULL);
    if ($jwt_algorithm === NULL) {
      $logger->error('Missing or unsupported hashing algorithm %algorithm in server @server configuration.', [
        '%algorithm' => $backend_config['algorithm'] ?? 'NULL',
        '@server' => $server->id(),
      ]);
      return $this->getJsonResponseWithMessage(500, 'Server configuration error.');
    }

    $signed_parameters = $request->request->get('signed_parameters');
    if (!is_string($signed_parameters)) {
      $logger->notice('Callback received for meeting @uuid without signed_parameters.', [
        '@uuid' => $uuid,
      ]);
      return $this->getJsonResponseWithMessage(400, 'Missing signed_parameters.');
    }

    try {
      $payload = (array) JWT::decode($signed_parameters, new Key($key->getKeyValue(), $jwt_algorithm));
    }
    catch (\UnexpectedValueException $e) {
      // The validation failed, so the shared secret doesn't match.
      $logger->notice('JWT validation failed for meeting @uuid: @message', [
        '@uuid' => $uuid,
        '@message' => $e->getMessage(),
      ]);
      return $this->getJsonResponseWithMessage(401, 'The shared secret does not match.');
    }

    // Validate the payload: all keys should exist, and the meeting ID should
    // match. Meeting ID for BBB is our UUID.
    if (
      !isset($payload['record_id']) ||
      !isset($payload['meeting_id']) ||
      $payload['meeting_id'] !== $meeting->uuid()
    ) {
      $logger->error('Invalid signed payload received for meeting @uuid.', [
        '@uuid' => $uuid,
      ]);
      return $this->getJsonResponseWithMessage(400, 'Invalid signed payload.');
    }

    $event = new RecordingReadyEvent(
      $meeting->uuid(),
      $payload['record_id'],
    );
    $this->eventDispatcher->dispatch($event);

    // Everything was received correctly.
    return new Response(status: 204);
  }

  /**
   * Maps a BBB hashing algorithm to the corresponding JWT HMAC algorithm.
   *
   * We allow NULL to be passed when algorithm is not set, to simplify the
   * logging of this bad configuration scenario.
   *
   * @param string|null $bbb_algorithm
   *   The BBB hashing algorithm, or NULL if not configured.
   *
   * @return string|null
   *   The JWT algorithm identifier, or NULL if unsupported.
   */
  protected function mapToJwtAlgorithm(?string $bbb_algorithm): ?string {
    if ($bbb_algorithm === NULL) {
      return NULL;
    }

    foreach (JWT::$supported_algs as $jwt_algorithm => [$function, $hash]) {
      if ($function === 'hash_hmac' && strcasecmp($hash, $bbb_algorithm) === 0) {
        return $jwt_algorithm;
      }
    }

    return NULL;
  }

  /**
   * Returns a JSON response with a message.
   *
   * @param int $status_code
   *   The response status code.
   * @param string $message
   *   The response message.
   *
   * @return \Symfony\Component\HttpFoundation\JsonResponse
   *   The response.
   */
  protected function getJsonResponseWithMessage(int $status_code, string $message): JsonResponse {
    return new JsonResponse([
      'message' => $message,
    ], status: $status_code);
  }

}
