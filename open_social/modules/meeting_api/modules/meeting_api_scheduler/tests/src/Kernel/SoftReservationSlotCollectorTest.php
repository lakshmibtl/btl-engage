<?php

declare(strict_types=1);

namespace Drupal\Tests\meeting_api_scheduler\Kernel;

use Drupal\KernelTests\KernelTestBase;
use Drupal\meeting_api\Entity\Meeting;
use Drupal\meeting_api\Entity\MeetingType;
use Drupal\meeting_api\Entity\Server;
use Drupal\meeting_api_scheduler\Service\SoftReservationSlotCollector;
use Drupal\meeting_api_scheduler\ValueObject\MeetingRequest;
use Drupal\Tests\meeting_api_scheduler\Traits\ReservationsCreationTrait;
use Drupal\Tests\meeting_api_scheduler\Traits\SoftReservationsTableTrait;
use Drupal\Tests\user\Traits\UserCreationTrait;

/**
 * Tests the soft reservations slot collector service.
 *
 * @group meeting_api_scheduler
 */
final class SoftReservationSlotCollectorTest extends KernelTestBase {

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
    $this->installEntitySchema('user');
    $this->installSchema('meeting_api_scheduler', ['meeting_api_scheduler_soft_reservations']);
    // Make sure uid 1 is created.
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
      'backend' => 'bar',
    ])->save();

    MeetingType::create([
      'id' => 'foo_type',
      'label' => 'Foo type',
      'server_id' => 'foo_server',
    ])->save();

    $this->createUser();
    $this->createMeeting(
      label: 'A meeting related to a request',
      bundle: 'foo_type',
      start_date: '2025-09-01T10:00:00',
      end_date:'2025-09-01T11:00:00',
      timezone: 'UTC',
      attendees: 5,
    );
  }

  /**
   * Provider for slots collect.
   *
   * @return \Generator
   *   Test case generator.
   */
  public static function dataProvider(): \Generator {
    yield 'Return the slot when the soft reservation is within the meeting request range.' => [
      [
        [
          'start_date' => '2025-09-01T10:00:00',
          'end_date' => '2025-09-01T11:00:00',
          'type' => 'foo_server',
          'timezone' => 'UTC',
          'attendees' => 10,
        ],
        [
          'start_date' => '2025-09-02T10:00:00',
          'end_date' => '2025-09-02T11:00:00',
          'type' => 'foo_server',
          'timezone' => 'UTC',
          'attendees' => 20,
        ],
        [
          'start_date' => '2025-09-03T10:00:00',
          'end_date' => '2025-09-03T11:00:00',
          'timezone' => 'UTC',
          'type' => 'foo_server',
          'attendees' => 30,
        ],
      ],
      new MeetingRequest(
        startTime: new \DateTimeImmutable('2025-09-02T00:00:00', new \DateTimeZone('UTC')),
        endTime: new \DateTimeImmutable('2025-09-03T00:00:00', new \DateTimeZone('UTC')),
        attendeesCount: 30,
        serverId: 'foo_server',
      ),
      [
        [
          'date' => new \DateTimeImmutable('2025-09-02T10:00:00', new \DateTimeZone('UTC')),
          'attendees' => 20,
          'weight' => 1,
        ],
        [
          'date' => new \DateTimeImmutable('2025-09-02T11:00:00', new \DateTimeZone('UTC')),
          'attendees' => -20,
          'weight' => 2,
        ],
      ],
    ];

    yield 'Timezone differences respect UTC equivalence in the meeting request.' => [
      [
        [
          'start_date' => '2025-09-01T05:00:00',
          'end_date' => '2025-09-01T06:00:00',
          'timezone' => 'UTC',
          'type' => 'foo_server',
          'attendees' => 10,
        ],
        [
          'start_date' => '2025-09-02T03:00:00',
          'end_date' => '2025-09-02T04:00:00',
          'timezone' => 'UTC',
          'type' => 'foo_server',
          'attendees' => 20,
        ],
      ],
      new MeetingRequest(
        // UTC: 2025-09-01 05:00:00.
        startTime: new \DateTimeImmutable('2025-09-01T00:00:00', new \DateTimeZone('America/Los_angeles')),
        // UTC: 2025-09-01 05:00:00.
        endTime: new \DateTimeImmutable('2025-09-02T00:00:00', new \DateTimeZone('America/Los_angeles')),
        attendeesCount: 30,
        serverId: 'foo_server',
      ),
      [
        [
          'date' => new \DateTimeImmutable('2025-09-02T03:00:00', new \DateTimeZone('UTC')),
          'attendees' => 20,
          'weight' => 1,
        ],
        [
          'date' => new \DateTimeImmutable('2025-09-02T04:00:00', new \DateTimeZone('UTC')),
          'attendees' => -20,
          'weight' => 2,
        ],
      ],
    ];

    yield 'Timezone differences respect UTC equivalence in the soft reservation.' => [
      [
        [
          'start_date' => '2025-09-01T05:00:00',
          'end_date' => '2025-09-01T06:00:00',
          // Los Angeles timezone (UTC-07:00).
          'timezone' => 'America/Los_angeles',
          'type' => 'foo_server',
          'attendees' => 10,
        ],
      ],
      new MeetingRequest(
        startTime: new \DateTimeImmutable('2025-09-01T12:00:00', new \DateTimeZone('UTC')),
        endTime: new \DateTimeImmutable('2025-09-01T13:00:00', new \DateTimeZone('UTC')),
        attendeesCount: 30,
        serverId: 'foo_server',
      ),
      [
        [
          'date' => new \DateTimeImmutable('2025-09-01T12:00:00', new \DateTimeZone('UTC')),
          'attendees' => 10,
          'weight' => 1,
        ],
        [
          'date' => new \DateTimeImmutable('2025-09-01T13:00:00', new \DateTimeZone('UTC')),
          'attendees' => -10,
          'weight' => 2,
        ],
      ],
    ];

    yield 'Slots belong to the same server.' => [
      [
        [
          'start_date' => '2025-09-01T10:00:00',
          'end_date' => '2025-09-01T11:00:00',
          'type' => 'foo_server',
          'timezone' => 'UTC',
          'attendees' => 10,
        ],
        [
          'start_date' => '2025-09-01T11:00:00',
          'end_date' => '2025-09-01T12:00:00',
          'type' => 'bar_server',
          'timezone' => 'UTC',
          'attendees' => 20,
        ],
      ],
      new MeetingRequest(
        startTime: new \DateTimeImmutable('2025-09-01T00:00:00', new \DateTimeZone('UTC')),
        endTime: new \DateTimeImmutable('2025-09-02T00:00:00', new \DateTimeZone('UTC')),
        attendeesCount: 30,
        serverId: 'foo_server',
      ),
      [
        [
          'date' => new \DateTimeImmutable('2025-09-01T10:00:00', new \DateTimeZone('UTC')),
          'attendees' => 10,
          'weight' => 1,
        ],
        [
          'date' => new \DateTimeImmutable('2025-09-01T11:00:00', new \DateTimeZone('UTC')),
          'attendees' => -10,
          'weight' => 2,
        ],
      ],
    ];

    yield 'Include unlimited-attendee soft reservation.' => [
      [
        [
          'start_date' => '2025-09-01T10:00:00',
          'end_date' => '2025-09-01T11:00:00',
          'type' => 'foo_server',
          'timezone' => 'UTC',
          'attendees' => Meeting::ATTENDEES_UNLIMITED,
        ],
      ],
      new MeetingRequest(
        startTime: new \DateTimeImmutable('2025-09-01T00:00:00', new \DateTimeZone('UTC')),
        endTime: new \DateTimeImmutable('2025-09-02T00:00:00', new \DateTimeZone('UTC')),
        attendeesCount: 30,
        serverId: 'foo_server',
      ),
      [
        [
          'date' => new \DateTimeImmutable('2025-09-01T10:00:00', new \DateTimeZone('UTC')),
          'attendees' => INF,
          'weight' => 1,
        ],
        [
          'date' => new \DateTimeImmutable('2025-09-01T11:00:00', new \DateTimeZone('UTC')),
          'attendees' => -INF,
          'weight' => 2,
        ],
      ],
    ];

    yield 'The meeting referenced in the meeting request is excluded.' => [
      [
        [
          'start_date' => '2025-09-01T10:00:00',
          'end_date' => '2025-09-01T11:00:00',
          'type' => 'foo_server',
          'timezone' => 'UTC',
          'attendees' => 10,
          // This is a flag to use the meeting uuid in this reservation.
          'referenced_meeting' => '1',
        ],
        [
          'start_date' => '2025-09-01T11:00:00',
          'end_date' => '2025-09-01T12:00:00',
          'type' => 'foo_server',
          'timezone' => 'UTC',
          'attendees' => 20,
        ],
      ],
      new MeetingRequest(
        startTime: new \DateTimeImmutable('2025-09-01T00:00:00', new \DateTimeZone('UTC')),
        endTime: new \DateTimeImmutable('2025-09-02T00:00:00', new \DateTimeZone('UTC')),
        attendeesCount: 30,
        serverId: 'foo_server',
        // We always expect the first meeting to be referenced.
        meetingId: '1',
      ),
      [
        [
          'date' => new \DateTimeImmutable('2025-09-01T11:00:00', new \DateTimeZone('UTC')),
          'attendees' => 20,
          'weight' => 1,
        ],
        [
          'date' => new \DateTimeImmutable('2025-09-01T12:00:00', new \DateTimeZone('UTC')),
          'attendees' => -20,
          'weight' => 2,
        ],
      ],
    ];

    yield 'Slots returned are calculated using exclusive ends' => [
      [
        [
          'start_date' => '2025-09-30T22:00:00',
          'end_date' => '2025-09-01T00:00:00',
          'type' => 'foo_server',
          'timezone' => 'UTC',
          'attendees' => 50,
        ],
        [
          'start_date' => '2025-09-02T00:00:00',
          'end_date' => '2025-09-03T01:00:00',
          'type' => 'foo_server',
          'timezone' => 'UTC',
          'attendees' => 50,
        ],
      ],
      new MeetingRequest(
        startTime: new \DateTimeImmutable('2025-09-01T00:00:00', new \DateTimeZone('UTC')),
        endTime: new \DateTimeImmutable('2025-09-02T00:00:00', new \DateTimeZone('UTC')),
        attendeesCount: 30,
        serverId: 'foo_server',
      ),
      [],
    ];

    yield 'Slots for overlapping soft reservation are not merged; they are just appended one after another.' => [
      [
        [
          'start_date' => '2025-09-01T10:00:00',
          'end_date' => '2025-09-01T11:00:00',
          'type' => 'foo_server',
          'timezone' => 'UTC',
          'attendees' => 10,
        ],
        [
          'start_date' => '2025-09-01T10:00:00',
          'end_date' => '2025-09-01T11:00:00',
          'type' => 'foo_server',
          'timezone' => 'UTC',
          'attendees' => 20,
        ],
      ],
      new MeetingRequest(
        startTime: new \DateTimeImmutable('2025-09-01T00:00:00', new \DateTimeZone('UTC')),
        endTime: new \DateTimeImmutable('2025-09-02T00:00:00', new \DateTimeZone('UTC')),
        attendeesCount: 30,
        serverId: 'foo_server',
      ),
      [
        [
          'date' => new \DateTimeImmutable('2025-09-01T10:00:00', new \DateTimeZone('UTC')),
          'attendees' => 10,
          'weight' => 1,
        ],
        [
          'date' => new \DateTimeImmutable('2025-09-01T11:00:00', new \DateTimeZone('UTC')),
          'attendees' => -10,
          'weight' => 2,
        ],
        [
          'date' => new \DateTimeImmutable('2025-09-01T10:00:00', new \DateTimeZone('UTC')),
          'attendees' => 20,
          'weight' => 1,
        ],
        [
          'date' => new \DateTimeImmutable('2025-09-01T11:00:00', new \DateTimeZone('UTC')),
          'attendees' => -20,
          'weight' => 2,
        ],
      ],
    ];
  }

  /**
   * Tests slots collecting from the soft reservation slot collector service.
   *
   * @dataProvider dataProvider
   */
  public function testGetSlots(array $reservations, MeetingRequest $meeting_request, array $expected_slots): void {
    $this->createSoftReservations($reservations);

    $slots = \Drupal::service(SoftReservationSlotCollector::class)->getSlots($meeting_request);
    $this->assertEquals($expected_slots, $slots);
  }

}
