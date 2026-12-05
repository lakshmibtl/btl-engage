<?php

declare(strict_types=1);

namespace Drupal\Tests\meeting_api_bbb_recordings_example\Kernel;

use Drupal\Core\Http\ClientFactory;
use Drupal\Core\Session\AccountInterface;
use Drupal\KernelTests\KernelTestBase;
use Drupal\Tests\meeting_api_bbb\Traits\MockHttpClientTrait;
use Drupal\Tests\user\Traits\UserCreationTrait;
use Drupal\meeting_api\Entity\Meeting;
use Drupal\meeting_api\Entity\MeetingType;
use GuzzleHttp\Client;
use Psr\Http\Message\ResponseInterface;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpKernel\HttpKernelInterface;

/**
 * Tests the ViewRecordingController.
 *
 * @group meeting_api_bbb_recordings_example
 */
class ViewRecordingControllerTest extends KernelTestBase {

  use MockHttpClientTrait;
  use UserCreationTrait;

  /**
   * The user account used for access checks.
   */
  private readonly AccountInterface $user;

  /**
   * {@inheritdoc}
   */
  protected static $modules = [
    'datetime_range_timezone',
    'field',
    'key',
    'meeting_api',
    'meeting_api_bbb',
    'meeting_api_bbb_recordings',
    'meeting_api_bbb_recordings_example',
    'system',
    'user',
  ];

  /**
   * {@inheritdoc}
   */
  protected function setUp(): void {
    parent::setUp();

    $this->installEntitySchema('meeting_api_server');
    $this->installEntitySchema('meeting_api_meeting_type');
    $this->installEntitySchema('meeting_api_meeting');
    $this->installEntitySchema('user');
    $this->installConfig(['meeting_api_bbb_recordings_example']);

    $this->container->get('module_handler')->loadInclude('user', 'install');
    user_install();

    $this->user = $this->createUser(['administer meeting_api_meeting entities']);
  }

  /**
   * Tests that a meeting with the wrong bundle returns 404.
   */
  public function testWrongBundle(): void {
    MeetingType::create([
      'id' => 'other_type',
      'server_id' => 'bbb_example_server',
      'label' => 'Other type',
    ])->save();

    $meeting = Meeting::create([
      'bundle' => 'other_type',
      'label' => 'Test meeting',
    ]);
    $meeting->save();

    $this->assertSame(404, $this->doViewRecordingRequest($meeting->id())->getStatusCode());
  }

  /**
   * Tests that a meeting without a recording ID returns 404.
   */
  public function testEmptyRecordingId(): void {
    $meeting = Meeting::create([
      'bundle' => 'bbb_example',
      'label' => 'Test meeting',
    ]);
    $meeting->save();

    $this->assertSame(404, $this->doViewRecordingRequest($meeting->id())->getStatusCode());
  }

  /**
   * Tests a successful redirect to the video playback URL.
   */
  public function testSuccessfulRedirect(): void {
    $meeting = $this->createMeetingWithRecordingId('test-record-id');
    $this->mockHttpClientWithResponse(self::createTestResponseFromFile('getRecordings'));

    $response = $this->doViewRecordingRequest($meeting->id());
    $this->assertSame(302, $response->getStatusCode());
    $this->assertSame('https://example.org/video.mp4', $response->headers->get('Location'));
    $this->assertSame('must-revalidate, no-cache, private', $response->headers->get('Cache-Control'));
  }

  /**
   * Tests that a recording with no video format returns 404.
   */
  public function testNoVideoFormat(): void {
    $meeting = $this->createMeetingWithRecordingId('test-record-id');
    $this->mockHttpClientWithResponse(self::createTestResponseFromFile('getRecordings-no-video'));

    $this->assertSame(404, $this->doViewRecordingRequest($meeting->id())->getStatusCode());
  }

  /**
   * Tests that when multiple formats exist, the video format is used.
   */
  public function testMultipleFormatsPicksVideo(): void {
    $meeting = $this->createMeetingWithRecordingId('test-record-id');
    $this->mockHttpClientWithResponse(self::createTestResponseFromFile('getRecordings-multiple-formats'));

    $response = $this->doViewRecordingRequest($meeting->id());
    $this->assertSame(302, $response->getStatusCode());
    $this->assertSame('https://example.org/video.mp4', $response->headers->get('Location'));
  }

  /**
   * Tests that an API exception returns 404.
   */
  public function testApiException(): void {
    $meeting = $this->createMeetingWithRecordingId('test-record-id');
    $this->mockHttpClientWithException(new \RuntimeException('Connection failed'));

    $this->assertSame(404, $this->doViewRecordingRequest($meeting->id())->getStatusCode());
  }

  /**
   * Creates a meeting with a recording ID.
   *
   * @param string $record_id
   *   The recording ID.
   *
   * @return \Drupal\meeting_api\Entity\Meeting
   *   The created meeting entity.
   */
  private function createMeetingWithRecordingId(string $record_id): Meeting {
    $meeting = Meeting::create([
      'bundle' => 'bbb_example',
      'label' => 'Test meeting',
    ]);
    $meeting->set('field_recording_id', $record_id);
    $meeting->save();

    return $meeting;
  }

  /**
   * Mocks the HTTP client to return a given response.
   *
   * @param \Psr\Http\Message\ResponseInterface $response
   *   The response to return.
   */
  private function mockHttpClientWithResponse(ResponseInterface $response): void {
    $client = $this->getMockBuilder(Client::class)
      ->disableOriginalConstructor()
      ->onlyMethods(['request'])
      ->getMock();
    $client
      ->expects($this->once())
      ->method('request')
      ->willReturn($response);

    $this->replaceHttpClientFactory($client);
  }

  /**
   * Mocks the HTTP client to throw an exception.
   *
   * @param \Exception $exception
   *   The exception to throw.
   */
  private function mockHttpClientWithException(\Exception $exception): void {
    $client = $this->getMockBuilder(Client::class)
      ->disableOriginalConstructor()
      ->onlyMethods(['request'])
      ->getMock();
    $client
      ->expects($this->once())
      ->method('request')
      ->willThrowException($exception);

    $this->replaceHttpClientFactory($client);
  }

  /**
   * Replaces the HTTP client factory in the container with a mock.
   *
   * @param \GuzzleHttp\Client $client
   *   The mocked Guzzle client.
   */
  private function replaceHttpClientFactory(Client $client): void {
    $client_factory = $this->createMock(ClientFactory::class);
    $client_factory
      ->method('fromOptions')
      ->willReturn($client);

    $this->container->get('kernel')->rebuildContainer();
    $this->container = $this->container->get('kernel')->getContainer();
    \Drupal::setContainer($this->container);

    $this->container->set(ClientFactory::class, $client_factory);
    $this->container->set('http_client_factory', $client_factory);
  }

  /**
   * Sends a request to the view-recording route.
   *
   * @param int|string $meeting_id
   *   The meeting entity ID.
   *
   * @return \Symfony\Component\HttpFoundation\Response
   *   The response.
   */
  private function doViewRecordingRequest(int|string $meeting_id): Response {
    $this->container->get('current_user')->setAccount($this->user);

    $request = Request::create('/meeting/' . $meeting_id . '/view-recording');
    return $this->container->get(HttpKernelInterface::class)->handle($request);
  }

}
