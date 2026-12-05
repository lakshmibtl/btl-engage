<?php

declare(strict_types=1);

namespace Drupal\Tests\meeting_api_scheduler\Kernel;

use Drupal\Component\Utility\Crypt;
use Drupal\Core\Session\AnonymousUserSession;
use Drupal\Core\Site\Settings;
use Drupal\KernelTests\KernelTestBase;
use Drupal\meeting_api\Entity\Server;
use Drupal\Tests\user\Traits\UserCreationTrait;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpKernel\HttpKernelInterface;

/**
 * Tests the route that returns events for a period schedule.
 *
 * @group meeting_api_scheduler
 */
final class PeriodScheduleEventsRouteTest extends KernelTestBase {

  use UserCreationTrait;

  /**
   * {@inheritdoc}
   */
  protected static $modules = [
    'meeting_api',
    'meeting_api_scheduler',
    'meeting_api_test',
    'system',
    'user',
  ];

  /**
   * {@inheritdoc}
   */
  protected function setUp(): void {
    parent::setUp();

    $this->installEntitySchema('meeting_api_server');
    $this->installEntitySchema('user');
    $this->container->get('module_handler')->loadInclude('user', 'install');
    user_install();

    Server::create([
      'id' => 'foo_server',
      'label' => 'Foo server',
      'backend' => 'foo',
    ])->save();

    Server::create([
      'id' => 'bar_server',
      'label' => 'Bar server',
      'backend' => 'foo',
    ])->save();
  }

  /**
   * Tests the route access.
   */
  public function testRouteAccess(): void {
    $user = $this->createUser([
      'view any meeting_api server schedule',
    ]);
    $this->setCurrentUser($user);

    // Generate a valid settings key.
    $settings = [
      'attendees_count' => 1,
    ];
    $settings_key = Crypt::hmacBase64(serialize($settings) . 'foo_server', Settings::getHashSalt());
    \Drupal::keyValue('meeting_api_scheduler')->set($settings_key, $settings);

    $valid_path = '/meeting-api-scheduler/events/foo_server/' . $settings_key;
    // Test missing start/end/timeZone (with capital Z) query parameters
    // presence.
    $this->assertRouteAccess(
      Request::create($valid_path),
      400,
      'Parameter "start", "end" and "timeZone" are required.',
    );
    // Missing timeZone.
    $this->assertRouteAccess(
      Request::create($valid_path, parameters: [
        'start' => '2025-11-04T00:00:00',
        'end' => '2025-11-04T02:00:00',
      ]),
      400,
      'Parameter "start", "end" and "timeZone" are required.',
    );
    // Missing start.
    $this->assertRouteAccess(
      Request::create($valid_path, parameters: [
        'end' => '2025-11-04T02:00:00',
        'timeZone' => '+01:00',
      ]),
      400,
      'Parameter "start", "end" and "timeZone" are required.',
    );
    // Missing end.
    $this->assertRouteAccess(
      Request::create($valid_path, parameters: [
        'start' => '2025-11-04T00:00:00',
        'timeZone' => '+01:00',
      ]),
      400,
      'Parameter "start", "end" and "timeZone" are required.',
    );
    // Invalid start date.
    $this->assertRouteAccess(
      Request::create($valid_path, parameters: [
        'start' => '2025-11-04 00:00:00',
        'end' => '2025-11-04T02:00:00',
        'timeZone' => '+01:00',
      ]),
      400,
      'Invalid date point format: 2025-11-04 00:00:00+01:00 should match Y-m-d\TH:i:sP.',
    );
    // Invalid end date.
    $this->assertRouteAccess(
      Request::create($valid_path, parameters: [
        'start' => '2025-11-04T00:00:00',
        'end' => '2025-11-04 02:00:00',
        'timeZone' => '+01:00',
      ]),
      400,
      'Invalid date point format: 2025-11-04 02:00:00+01:00 should match Y-m-d\TH:i:sP.',
    );
    // Invalid timezone.
    $this->assertRouteAccess(
      Request::create($valid_path, parameters: [
        'start' => '2025-11-04T00:00:00',
        'end' => '2025-11-04T02:00:00',
        'timeZone' => 'random',
      ]),
      400,
      'Invalid date point format: 2025-11-04T00:00:00random should match Y-m-d\TH:i:sP.',
    );
    // End date more than one week after start date.
    $this->assertRouteAccess(
      Request::create($valid_path, parameters: [
        'start' => '2025-11-04T00:00:00',
        'end' => '2025-11-12T00:00:00',
        'timeZone' => '+01:00',
      ]),
      400,
      'The time period between start and end dates cannot exceed one week.',
    );
    // End date exactly one week after start date.
    $this->assertRouteAccess(
      Request::create($valid_path, parameters: [
        'start' => '2025-11-04T00:00:00',
        'end' => '2025-11-11T00:00:00',
        'timeZone' => '+01:00',
      ]),
      200,
    );
    // End date less than one week after start date.
    $this->assertRouteAccess(
      Request::create($valid_path, parameters: [
        'start' => '2025-11-04T00:00:00',
        'end' => '2025-11-08T00:00:00',
        'timeZone' => '+01:00',
      ]),
      200,
    );
    // Edge case: Exactly one week in leap year.
    $this->assertRouteAccess(
      Request::create($valid_path, parameters: [
        'start' => '2024-02-22T00:00:00',
        'end' => '2024-02-29T00:00:00',
        'timeZone' => '+01:00',
      ]),
      200,
    );

    $valid_query_params = [
      'start' => '2025-11-04T00:00:00',
      'end' => '2025-11-04T02:00:00',
      'timeZone' => '+01:00',
    ];
    // Invalid settings key.
    $this->assertRouteAccess(
      Request::create('/meeting-api-scheduler/events/foo_server/random_hash', parameters: $valid_query_params),
      400,
      'Invalid settings key.',
    );
    // Valid settings key, wrong server.
    $this->assertRouteAccess(
      Request::create('/meeting-api-scheduler/events/bar_server/' . $settings_key, parameters: $valid_query_params),
      400,
      'Invalid settings key.',
    );
    // Non-existing server.
    $this->assertRouteAccess(
      Request::create('/meeting-api-scheduler/events/fake_server/' . $settings_key, parameters: $valid_query_params),
      404,
    );
    // Valid request.
    $this->assertRouteAccess(
      Request::create($valid_path, parameters: $valid_query_params),
      200,
    );
    // Valid request, invalid method.
    $this->assertRouteAccess(
      Request::create($valid_path, method: 'POST', parameters: $valid_query_params),
      405,
    );

    // Only desired start parameter present, no end parameter.
    $this->assertRouteAccess(
      Request::create($valid_path, parameters: [
        'desiredStart' => '2025-11-04T09:00:00+01:00',
      ] + $valid_query_params),
      400,
      'Parameter "desiredStart" and "desiredEnd" are both required when one of them is present.',
    );
    // Only desired end parameter present, no start parameter.
    $this->assertRouteAccess(
      Request::create($valid_path, parameters: [
        'desiredEnd' => '2025-11-04T09:00:00+01:00',
      ] + $valid_query_params),
      400,
      'Parameter "desiredStart" and "desiredEnd" are both required when one of them is present.',
    );
    // Invalid desired start date.
    $this->assertRouteAccess(
      Request::create($valid_path, parameters: [
        'desiredStart' => '2025-11-04T09:30:00',
        'desiredEnd' => '2025-11-04T10:00:00+01:00',
      ] + $valid_query_params),
      400,
      'Invalid date point format: 2025-11-04T09:30:00 should match Y-m-d\TH:i:sP.',
    );
    // Invalid desired end date.
    $this->assertRouteAccess(
      Request::create($valid_path, parameters: [
        'desiredStart' => '2025-11-04T09:30:00+01:00',
        'desiredEnd' => '2025-11-04T10:00:00 01:00',
      ] + $valid_query_params),
      400,
      'Invalid date point format: 2025-11-04T10:00:00 01:00 should match Y-m-d\TH:i:sP.',
    );
    // Start date bigger than end date.
    $this->assertRouteAccess(
      Request::create($valid_path, parameters: [
        'desiredStart' => '2025-11-04T09:30:00+01:00',
        'desiredEnd' => '2025-11-04T09:00:00+01:00',
      ] + $valid_query_params),
      400,
      'Desired end date should be greater or equal to start date.',
    );
    // All valid parameters.
    $this->assertRouteAccess(
      Request::create($valid_path, parameters: [
        'desiredStart' => '2025-11-04T09:30:00+01:00',
        'desiredEnd' => '2025-11-04T10:00:00+01:00',
      ] + $valid_query_params),
      200,
    );

    // The permission is required to access the route.
    $this->setCurrentUser(new AnonymousUserSession());
    $this->assertRouteAccess(
      Request::create($valid_path, parameters: $valid_query_params),
      403,
    );
  }

  /**
   * Executes a request and asserts the response code of it.
   *
   * @param \Symfony\Component\HttpFoundation\Request $request
   *   The request.
   * @param int $expected_status_code
   *   The expected status code.
   * @param string|null $content
   *   The expected response content. Optional.
   */
  protected function assertRouteAccess(Request $request, int $expected_status_code, ?string $content = NULL): void {
    $response = $this->container->get(HttpKernelInterface::class)->handle($request);
    $this->assertEquals($expected_status_code, $response->getStatusCode());
    if ($content !== NULL) {
      $this->assertEquals($content, $response->getContent());
    }
  }

}
