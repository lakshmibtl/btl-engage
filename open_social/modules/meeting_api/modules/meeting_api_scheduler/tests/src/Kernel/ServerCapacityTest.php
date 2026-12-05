<?php

declare(strict_types=1);

namespace Drupal\Tests\meeting_api_scheduler\Kernel;

use Drupal\KernelTests\KernelTestBase;
use Drupal\meeting_api\Entity\MeetingType;
use Drupal\meeting_api\Entity\Server;
use Drupal\meeting_api\MeetingInterface;
use Drupal\meeting_api_scheduler\Entity\TimeConstraint;
use Drupal\meeting_api_scheduler\ValueObject\MeetingRequest;
use Drupal\Tests\meeting_api_scheduler\Traits\ReservationsCreationTrait;
use Drupal\Tests\meeting_api_scheduler\Traits\SoftReservationsTableTrait;
use Drupal\Tests\user\Traits\UserCreationTrait;
use League\Period\Period;

/**
 * Tests the server capacity plugin.
 *
 * @group meeting_api_scheduler
 */
final class ServerCapacityTest extends KernelTestBase {

  use UserCreationTrait;
  use SoftReservationsTableTrait;
  use ReservationsCreationTrait;

  /**
   * {@inheritdoc}
   */
  protected static $modules = [
    'user',
    'datetime_range_timezone',
    'meeting_api',
    'meeting_api_test',
    'meeting_api_scheduler',
    'meeting_api_scheduler_test',
  ];

  /**
   * {@inheritdoc}
   */
  protected function setUp(): void {
    parent::setUp();

    $this->installEntitySchema('meeting_api_server');
    $this->installEntitySchema('meeting_api_meeting_type');
    $this->installEntitySchema('meeting_api_meeting');
    $this->installEntitySchema('meeting_api_time_constraint');
    $this->installEntitySchema('user');
    $this->installSchema('meeting_api_scheduler', ['meeting_api_scheduler_soft_reservations']);
    // Make sure uid 1 is created.
    $this->container->get('module_handler')->loadInclude('user', 'install');
    user_install();

    $this->createUser();

    Server::create([
      'id' => 'foo_server',
      'label' => 'Foo server',
      'backend' => 'foo',
    ])->save();

    // We make sure we have bundles with different servers, also the same.
    MeetingType::create([
      'id' => 'foo_type',
      'label' => 'Foo type',
      'server_id' => 'foo_server',
    ])->save();

    TimeConstraint::create([
      'id' => 'capacity_constraint',
      'label' => 'Capacity constraint',
      'server_id' => 'foo_server',
      'plugin_id' => 'server_capacity',
      'plugin_config' => [
        'users_limit' => 100,
      ],
    ])->save();
  }

  /**
   * Provider for slots collect.
   *
   * @return \Generator
   *   Test case generator.
   */
  public static function dataProvider(): \Generator {
    yield 'The server capacity collects meetings.' => [
      [
        'meetings' => [
          [
            'start_date' => '2025-09-09T10:00:00',
            'end_date' => '2025-09-09T11:00:00',
            'type' => 'foo_type',
            'timezone' => 'UTC',
            'attendees' => 80,
          ],
        ],
        'soft_reservations' => [],
      ],
      new MeetingRequest(
        startTime: new \DateTimeImmutable('2025-09-09 00:00:00', new \DateTimeZone('UTC')),
        endTime: new \DateTimeImmutable('2025-09-10 00:00:00', new \DateTimeZone('UTC')),
        attendeesCount: 30,
        serverId: 'foo_server',
      ),
      [
        '[2025-09-09T10:00:00+00:00, 2025-09-09T11:00:00+00:00[',
      ],
    ];

    yield 'The server capacity collects soft reservations.' => [
      [
        'meetings' => [],
        'soft_reservations' => [
          [
            'start_date' => '2025-09-10T10:00:00',
            'end_date' => '2025-09-10T11:00:00',
            'type' => 'foo_server',
            'timezone' => 'UTC',
            'attendees' => 80,
          ],
        ],
      ],
      new MeetingRequest(
        startTime: new \DateTimeImmutable('2025-09-10 00:00:00', new \DateTimeZone('UTC')),
        endTime: new \DateTimeImmutable('2025-09-11 00:00:00', new \DateTimeZone('UTC')),
        attendeesCount: 30,
        serverId: 'foo_server',
      ),
      [
        '[2025-09-10T10:00:00+00:00, 2025-09-10T11:00:00+00:00[',
      ],
    ];

    yield 'Overlapping slots are merged.' => [
      [
        'meetings' => [
          [
            'start_date' => '2025-09-11T10:00:00',
            'end_date' => '2025-09-11T11:30:00',
            'type' => 'foo_type',
            'timezone' => 'UTC',
            'attendees' => 80,
          ],
        ],
        'soft_reservations' => [
          [
            'start_date' => '2025-09-11T11:00:00',
            'end_date' => '2025-09-11T12:00:00',
            'type' => 'foo_server',
            'timezone' => 'UTC',
            'attendees' => 80,
          ],
        ],
      ],
      new MeetingRequest(
        startTime: new \DateTimeImmutable('2025-09-11 00:00:00', new \DateTimeZone('UTC')),
        endTime: new \DateTimeImmutable('2025-09-12 00:00:00', new \DateTimeZone('UTC')),
        attendeesCount: 30,
        serverId: 'foo_server',
      ),
      [
        '[2025-09-11T10:00:00+00:00, 2025-09-11T12:00:00+00:00[',
      ],
    ];

    yield 'Slots not exceeding the limit are not part of the returned sequence.' => [
      [
        'meetings' => [],
        'soft_reservations' => [
          [
            'start_date' => '2025-09-12T12:00:00',
            'end_date' => '2025-09-12T13:00:00',
            'type' => 'foo_server',
            'timezone' => 'UTC',
            'attendees' => 10,
          ],
        ],
      ],
      new MeetingRequest(
        startTime: new \DateTimeImmutable('2025-09-12 00:00:00', new \DateTimeZone('UTC')),
        endTime: new \DateTimeImmutable('2025-09-13 00:00:00', new \DateTimeZone('UTC')),
        attendeesCount: 30,
        serverId: 'foo_server',
      ),
      [],
    ];

    yield 'A slot with unlimited attendees is always part of the returned sequence.' => [
      [
        'meetings' => [
          [
            'start_date' => '2025-09-13T10:00:00',
            'end_date' => '2025-09-13T11:00:00',
            'type' => 'foo_type',
            'timezone' => 'UTC',
            'attendees' => MeetingInterface::ATTENDEES_UNLIMITED,
          ],
        ],
        'soft_reservations' => [],
      ],
      new MeetingRequest(
        startTime: new \DateTimeImmutable('2025-09-13 00:00:00', new \DateTimeZone('UTC')),
        endTime: new \DateTimeImmutable('2025-09-14 00:00:00', new \DateTimeZone('UTC')),
        attendeesCount: 30,
        serverId: 'foo_server',
      ),
      [
        '[2025-09-13T10:00:00+00:00, 2025-09-13T11:00:00+00:00[',
      ],
    ];
  }

  /**
   * Tests collect method from the server capacity plugin.
   *
   * @dataProvider dataProvider
   */
  public function testCollect(array $reservations, MeetingRequest $meeting_request, array $expected_slots): void {
    $this->createMeetings($reservations['meetings']);
    $this->createSoftReservations($reservations['soft_reservations']);

    $periods = TimeConstraint::load('capacity_constraint')->getPlugin()->collect($meeting_request)->toList();
    $fn_to_bourbaki = static fn(Period $p) => $p->toBourbaki(\DateTimeInterface::ATOM);
    $this->assertEquals($expected_slots, array_map($fn_to_bourbaki, $periods));
  }

}
