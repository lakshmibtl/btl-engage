<?php

declare(strict_types=1);

namespace Drupal\Tests\meeting_api_bbb_recordings\Kernel;

use Drupal\Core\DependencyInjection\ContainerBuilder;
use Drupal\KernelTests\KernelTestBase;
use Drupal\key\Entity\Key;
use Drupal\meeting_api\Entity\Meeting;
use Drupal\meeting_api\Entity\MeetingType;
use Drupal\meeting_api\Entity\Server;
use Drupal\meeting_api_bbb_recordings\Event\RecordingReadyEvent;
use Drupal\Tests\meeting_api_bbb\Traits\AssertUrlTrait;
use Drupal\Tests\meeting_api_bbb\Traits\MockHttpClientTrait;
use Drupal\Tests\user\Traits\UserCreationTrait;
use Firebase\JWT\JWT;
use Symfony\Component\EventDispatcher\EventSubscriberInterface;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpKernel\HttpKernelInterface;

/**
 * Tests the "recording ready" route.
 *
 * @group meeting_api_bbb_recordings
 */
class RecordingReadyRouteTest extends KernelTestBase implements EventSubscriberInterface {

  use AssertUrlTrait;
  use MockHttpClientTrait;
  use UserCreationTrait;

  /**
   * {@inheritdoc}
   */
  protected static $modules = [
    'datetime_range_timezone',
    'key',
    'meeting_api',
    'meeting_api_bbb',
    'meeting_api_bbb_recordings',
    'user',
  ];

  /**
   * A valid UUID that will be used for test meeting creation.
   */
  private const MEETING_UUID = '081453af-8227-4731-bda6-2a9cc4749c62';

  /**
   * A 32-byte secret used as the HMAC key for JWT signing in tests.
   */
  private const SECRET = '1234567890abcdefghijklmnopqrstuv';

  /**
   * RecordingReadyEvent instances received by the test subscriber.
   *
   * @var array<int, array{meetingId: string, recordId: string}>
   */
  private array $receivedRecordingReadyEvents = [];

  /**
   * {@inheritdoc}
   */
  protected function setUp(): void {
    parent::setUp();

    $this->installEntitySchema('meeting_api_server');
    $this->installEntitySchema('meeting_api_meeting_type');
    $this->installEntitySchema('meeting_api_meeting');
    $this->installEntitySchema('user');

    $this->container->get('module_handler')->loadInclude('user', 'install');
    user_install();

    $key = Key::create(['id' => 'bbb_test_key_id']);
    $key->setKeyValue(self::SECRET);
    $key->save();

    Server::create([
      'id' => 'bbb',
      'backend' => 'bigbluebutton',
      'label' => 'BBB server',
      'backend_config' => [
        'url' => 'https://bigbluebuttonserver.com',
        'key' => 'bbb_test_key_id',
        'algorithm' => 'sha256',
      ],
    ])->save();

    MeetingType::create([
      'id' => 'online',
      'server_id' => 'bbb',
      'label' => 'Online meeting type',
    ])->save();
  }

  /**
   * {@inheritdoc}
   */
  public function register(ContainerBuilder $container): void {
    parent::register($container);

    // Every time the container is rebuilt, ensure this object is subscribing to
    // events.
    $container->getDefinition('event_dispatcher')
      ->addMethodCall('addSubscriber', [$this]);
  }

  /**
   * Tests invalid requests to the "recording ready" route.
   *
   * This method uses a data provider because when a 4xx error is generated, a
   * sub-request is made to the related system 4xx page. During this
   * sub-request, the request context is changed and set to be a GET request.
   * This is not reset in kernel tests, and it would either make the test fail
   * with wrong status codes, or force us to manually tinker with the request
   * context.
   *
   * @param int $expected_status_code
   *   The expected status code.
   * @param \Symfony\Component\HttpFoundation\Request $request
   *   The request.
   * @param string $expected_content_type
   *   The expected response Content-Type header.
   * @param string|null $expected_response
   *   The expected response.
   *
   * @dataProvider invalidRequestsDataProvider
   */
  public function testInvalidRequests(int $expected_status_code, Request $request, string $expected_content_type, ?string $expected_response = NULL): void {
    $meeting = Meeting::create([
      'bundle' => 'online',
      'label' => $this->randomMachineName(),
      'uuid' => self::MEETING_UUID,
    ]);
    $meeting->save();

    $response = $this->container->get(HttpKernelInterface::class)->handle($request);
    $this->assertSame($expected_status_code, $response->getStatusCode());
    $this->assertSame($expected_content_type, $response->headers->get('Content-Type'));
    if ($expected_response) {
      $this->assertSame($expected_response, $response->getContent());
    }

    $this->assertCount(0, $this->receivedRecordingReadyEvents);
  }

  /**
   * Data provider for invalid requests to the "recording ready" route.
   *
   * @return \Generator
   *   The test cases generator.
   */
  public static function invalidRequestsDataProvider(): \Generator {
    yield 'Missing UUID' => [
      404,
      Request::create('/meeting-api/bigbluebutton/recording-ready/', 'POST'),
      'text/plain',
    ];

    yield 'Invalid UUID' => [
      404,
      Request::create('/meeting-api/bigbluebutton/recording-ready/3e52da93-d204-4b77-8174-6201ef349c9z', 'POST'),
      'text/plain',
    ];

    $valid_uuid = '3e52da93-d204-4b77-8174-6201ef349c9a';
    yield 'Non-existent meeting' => [
      410,
      Request::create('/meeting-api/bigbluebutton/recording-ready/' . $valid_uuid, 'POST'),
      'application/json',
      '{"message":"Meeting not found."}',
    ];

    $valid_uri = '/meeting-api/bigbluebutton/recording-ready/' . self::MEETING_UUID;
    yield 'Invalid HTTP method' => [
      405,
      Request::create($valid_uri),
      'text/plain',
    ];

    yield 'Missing signed_parameters' => [
      400,
      Request::create($valid_uri, 'POST'),
      'application/json',
      '{"message":"Missing signed_parameters."}',
    ];

    yield 'Invalid payload' => [
      401,
      Request::create($valid_uri, 'POST', ['signed_parameters' => 'a']),
      'application/json',
      '{"message":"The shared secret does not match."}',
    ];

    $fn_encode = static fn (array $payload) => JWT::encode($payload, self::SECRET, 'HS256');
    yield 'Payload missing meeting_id' => [
      400,
      Request::create($valid_uri, 'POST', [
        'signed_parameters' => $fn_encode([
          'record_id' => '1234-abcd',
        ]),
      ]),
      'application/json',
      '{"message":"Invalid signed payload."}',
    ];

    yield 'Payload missing record_id' => [
      400,
      Request::create($valid_uri, 'POST', [
        'signed_parameters' => $fn_encode([
          'meeting_id' => self::MEETING_UUID,
        ]),
      ]),
      'application/json',
      '{"message":"Invalid signed payload."}',
    ];

    yield 'Payload with meeting_id not matching' => [
      400,
      Request::create($valid_uri, 'POST', [
        'signed_parameters' => $fn_encode([
          'meeting_id' => $valid_uuid,
          'record_id' => '1234-abcd',
        ]),
      ]),
      'application/json',
      '{"message":"Invalid signed payload."}',
    ];
  }

  /**
   * Tests that a missing or unsupported algorithm in server config returns 500.
   *
   * @param string|null $algorithm
   *   The algorithm to set, or NULL to remove the key entirely.
   *
   * @dataProvider unsupportedAlgorithmDataProvider
   */
  public function testUnsupportedAlgorithm(?string $algorithm): void {
    // Write directly to config storage to bypass the plugin collection which
    // would merge in default configuration values.
    $config = $this->container->get('config.factory')->getEditable('meeting_api.meeting_api_server.bbb');
    $backend_config = $config->get('backend_config');
    if ($algorithm === NULL) {
      unset($backend_config['algorithm']);
    }
    else {
      $backend_config['algorithm'] = $algorithm;
    }
    $config->set('backend_config', $backend_config);
    $config->save();

    // The JWT encoding algorithm is irrelevant here: the controller returns
    // 500 before reaching JWT validation due to the missing or unsupported
    // server algorithm configuration.
    $response = $this->doRecordingReadyRequest(self::SECRET, 'HS256');
    $this->assertSame(500, $response->getStatusCode());
    $this->assertSame('application/json', $response->headers->get('Content-Type'));
    $this->assertSame('{"message":"Server configuration error."}', $response->getContent());
    $this->assertCount(0, $this->receivedRecordingReadyEvents);
  }

  /**
   * Data provider for unsupported algorithm scenarios.
   *
   * @return \Generator
   *   The test cases generator.
   */
  public static function unsupportedAlgorithmDataProvider(): \Generator {
    yield 'missing algorithm' => [
      NULL,
    ];
    yield 'unsupported algorithm' => [
      'md5',
    ];
  }

  /**
   * Tests that supported algorithms are correctly mapped for JWT validation.
   *
   * @param string $algorithm
   *   The BBB hashing algorithm.
   * @param string $jwt_algorithm
   *   The expected JWT HMAC algorithm identifier.
   * @param string $key_value
   *   The key value to use for JWT encoding.
   *
   * @dataProvider supportedAlgorithmDataProvider
   */
  public function testSupportedAlgorithm(string $algorithm, string $jwt_algorithm, string $key_value): void {
    $key = Key::create(['id' => 'bbb_test_key_' . $algorithm]);
    $key->setKeyValue($key_value);
    $key->save();

    $server = Server::load('bbb');
    $backend_config = $server->get('backend_config');
    $backend_config['algorithm'] = $algorithm;
    $backend_config['key'] = 'bbb_test_key_' . $algorithm;
    $server->set('backend_config', $backend_config);
    $server->save();

    $response = $this->doRecordingReadyRequest($key_value, $jwt_algorithm);
    $this->assertSame(204, $response->getStatusCode());
    $this->assertCount(1, $this->receivedRecordingReadyEvents);
    $this->assertSame(self::MEETING_UUID, $this->receivedRecordingReadyEvents[0]['meetingId']);
    $this->assertSame('1234-abcd', $this->receivedRecordingReadyEvents[0]['recordId']);
  }

  /**
   * Data provider for supported algorithm scenarios.
   *
   * @return \Generator
   *   The test cases generator.
   */
  public static function supportedAlgorithmDataProvider(): \Generator {
    yield 'sha256 maps to HS256' => [
      'sha256', 'HS256', self::SECRET,
    ];
    // HS384 requires a key of at least 48 bytes.
    yield 'sha384 maps to HS384' => [
      'sha384', 'HS384', self::SECRET . substr(self::SECRET, 0, 16),
    ];
    // HS512 requires a key of at least 64 bytes.
    yield 'sha512 maps to HS512' => [
      'sha512', 'HS512', self::SECRET . self::SECRET,
    ];
  }

  /**
   * Creates a meeting and sends a recording-ready request.
   *
   * @param string $key_value
   *   The key value to use for JWT encoding.
   * @param string $jwt_algorithm
   *   The JWT HMAC algorithm identifier.
   *
   * @return \Symfony\Component\HttpFoundation\Response
   *   The response.
   */
  private function doRecordingReadyRequest(string $key_value, string $jwt_algorithm): Response {
    $meeting = Meeting::create([
      'bundle' => 'online',
      'label' => $this->randomMachineName(),
      'uuid' => self::MEETING_UUID,
    ]);
    $meeting->save();

    $uri = '/meeting-api/bigbluebutton/recording-ready/' . self::MEETING_UUID;
    $request = Request::create($uri, 'POST', [
      'signed_parameters' => JWT::encode([
        'meeting_id' => self::MEETING_UUID,
        'record_id' => '1234-abcd',
      ], $key_value, $jwt_algorithm),
    ]);

    return $this->container->get(HttpKernelInterface::class)->handle($request);
  }

  /**
   * {@inheritdoc}
   */
  public static function getSubscribedEvents(): array {
    return [
      RecordingReadyEvent::class => ['onRecordingReady'],
    ];
  }

  /**
   * Records dispatched RecordingReadyEvent instances.
   *
   * @param \Drupal\meeting_api_bbb_recordings\Event\RecordingReadyEvent $event
   *   The event.
   */
  public function onRecordingReady(RecordingReadyEvent $event): void {
    $this->receivedRecordingReadyEvents[] = [
      'meetingId' => $event->meetingId,
      'recordId' => $event->recordId,
    ];
  }

}
