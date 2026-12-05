<?php

declare(strict_types=1);

namespace Drupal\Tests\meeting_api_scheduler\Kernel;

use Drupal\KernelTests\KernelTestBase;
use Drupal\meeting_api\Entity\Server;
use Drupal\meeting_api_scheduler\Service\TimeslotSuggester;
use Drupal\meeting_api_scheduler\ValueObject\MeetingRequest;
use Drupal\meeting_api_scheduler_test\StateBasedCollector;
use Drupal\Tests\meeting_api_scheduler\Traits\ReservationsCreationTrait;
use League\Period\Period;

/**
 * Tests suggester service.
 *
 * @group meeting_api_scheduler
 */
final class TimeSlotSuggesterTest extends KernelTestBase {

  use ReservationsCreationTrait;

  /**
   * {@inheritdoc}
   */
  protected static $modules = [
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
    $this->installEntitySchema('meeting_api_time_constraint');

    Server::create([
      'id' => 'foo_server',
      'label' => 'Foo server',
      'backend' => 'foo',
    ])->save();
  }

  /**
   * Tests suggest slot method.
   *
   * @dataProvider dataProvider
   */
  public function testSuggestSlot(
    array $occupied_slots,
    Period $preferred_time,
    ?Period $expected_time,
    array $exception = [],
  ): void {
    if (!empty($exception)) {
      $this->expectException($exception['class']);
      $this->expectExceptionMessage($exception['message']);
    }

    \Drupal::state()->set(StateBasedCollector::STATE_KEY, $occupied_slots);

    $resulting_suggestion = $this->container->get(TimeslotSuggester::class)->suggestSlot(
      new MeetingRequest(
        startTime: new \DateTimeImmutable('2025-09-21T00:00:00', new \DateTimeZone('UTC')),
        endTime: new \DateTimeImmutable('2025-09-22T00:00:00', new \DateTimeZone('UTC')),
        attendeesCount: 30,
        serverId: 'foo_server',
      ),
      $preferred_time->startDate,
      $preferred_time->endDate
    );

    $this->assertEquals($expected_time, $resulting_suggestion, sprintf(
      'The expected suggestion %s does not match the resulting suggestion %s',
      $expected_time?->toBourbaki(\DateTimeInterface::ATOM) ?? 'NULL',
      $resulting_suggestion?->toBourbaki(\DateTimeInterface::ATOM) ?? 'NULL',
    ));
  }

  /**
   * Provider for the suggest slot method.
   *
   * @return \Generator
   *   Test case generator.
   */
  public static function dataProvider(): \Generator {
    yield 'No occupied slots in the timeframe, the suggested time is the preferred time.' => [
      'occupied_slots' => [],
      'preferred_time' => Period::fromDate(
        new \DateTimeImmutable('2025-09-21T10:00:00', new \DateTimeZone('UTC')),
        new \DateTimeImmutable('2025-09-21T11:00:00', new \DateTimeZone('UTC')),
      ),
      'expected_time' => Period::fromDate(
        new \DateTimeImmutable('2025-09-21T10:00:00', new \DateTimeZone('UTC')),
        new \DateTimeImmutable('2025-09-21T11:00:00', new \DateTimeZone('UTC')),
      ),
    ];

    yield 'If the preferred time slot is free, the preferred time is suggested.' => [
      'occupied_slots' => [
        'foo_server' => [
          '[2025-09-21T12:00:00+00:00, 2025-09-22T13:00:00+00:00[',
        ],
      ],
      'preferred_time' => Period::fromDate(
        new \DateTimeImmutable('2025-09-21T10:00:00', new \DateTimeZone('UTC')),
        new \DateTimeImmutable('2025-09-21T11:00:00', new \DateTimeZone('UTC')),
      ),
      'expected_time' => Period::fromDate(
        new \DateTimeImmutable('2025-09-21T10:00:00', new \DateTimeZone('UTC')),
        new \DateTimeImmutable('2025-09-21T11:00:00', new \DateTimeZone('UTC')),
      ),
    ];

    yield 'There are no free slots in the requested timeframe, NULL is returned.' => [
      'occupied_slots' => [
        'foo_server' => [
          '[2025-09-20T12:00:00+00:00, 2025-09-23T13:00:00+00:00[',
        ],
      ],
      'preferred_time' => Period::fromDate(
        new \DateTimeImmutable('2025-09-21T10:00:00', new \DateTimeZone('UTC')),
        new \DateTimeImmutable('2025-09-21T11:00:00', new \DateTimeZone('UTC')),
      ),
      'expected_time' => NULL,
    ];

    yield 'There are no free slots since the biggest free is slot is smaller that the preferred.' => [
      'occupied_slots' => [
        'foo_server' => [
          '[2025-09-20T12:01:00+00:00, 2025-09-23T02:00:00+00:00[',
          '[2025-09-20T12:03:00+00:00, 2025-09-23T04:00:00+00:00[',
          '[2025-09-20T12:05:00+00:00, 2025-09-23T06:00:00+00:00[',
          '[2025-09-20T12:07:00+00:00, 2025-09-23T08:00:00+00:00[',
          '[2025-09-20T12:09:00+00:00, 2025-09-23T10:00:00+00:00[',
          '[2025-09-20T12:11:00+00:00, 2025-09-23T12:00:00+00:00[',
          '[2025-09-20T12:13:00+00:00, 2025-09-23T14:00:00+00:00[',
          '[2025-09-20T12:15:00+00:00, 2025-09-23T16:00:00+00:00[',
          '[2025-09-20T12:17:00+00:00, 2025-09-23T18:00:00+00:00[',
          '[2025-09-20T12:19:00+00:00, 2025-09-23T20:00:00+00:00[',
          '[2025-09-20T12:21:00+00:00, 2025-09-23T22:00:00+00:00[',
          '[2025-09-20T12:23:00+00:00, 2025-09-23T23:30:00+00:00[',
        ],
      ],
      'preferred_time' => Period::fromDate(
        new \DateTimeImmutable('2025-09-21T10:00:00', new \DateTimeZone('UTC')),
        new \DateTimeImmutable('2025-09-21T12:00:00', new \DateTimeZone('UTC')),
      ),
      'expected_time' => NULL,
    ];

    yield 'The closest possible time slot to the preferred time is partially before.' => [
      'occupied_slots' => [
        'foo_server' => [
          '[2025-09-21T10:30:00+00:00, 2025-09-21T12:00:00+00:00[',
        ],
      ],
      'preferred_time' => Period::fromDate(
        new \DateTimeImmutable('2025-09-21T10:00:00', new \DateTimeZone('UTC')),
        new \DateTimeImmutable('2025-09-21T11:00:00', new \DateTimeZone('UTC')),
      ),
      'expected_time' => Period::fromDate(
        new \DateTimeImmutable('2025-09-21T09:30:00', new \DateTimeZone('UTC')),
        new \DateTimeImmutable('2025-09-21T10:30:00', new \DateTimeZone('UTC')),
      ),
    ];

    yield 'The closest possible time slot to the preferred time is partially after.' => [
      'occupied_slots' => [
        'foo_server' => [
          '[2025-09-21T09:30:00+00:00, 2025-09-21T10:30:00+00:00[',
        ],
      ],
      'preferred_time' => Period::fromDate(
        new \DateTimeImmutable('2025-09-21T10:00:00', new \DateTimeZone('UTC')),
        new \DateTimeImmutable('2025-09-21T11:00:00', new \DateTimeZone('UTC')),
      ),
      'expected_time' => Period::fromDate(
        new \DateTimeImmutable('2025-09-21T10:30:00', new \DateTimeZone('UTC')),
        new \DateTimeImmutable('2025-09-21T11:30:00', new \DateTimeZone('UTC')),
      ),
    ];

    yield 'A occupied slot abuts the preferred time, suggestion is just after.' => [
      'occupied_slots' => [
        'foo_server' => [
          '[2025-09-21T10:00:00+00:00, 2025-09-21T11:00:00+00:00[',
        ],
      ],
      'preferred_time' => Period::fromDate(
        new \DateTimeImmutable('2025-09-21T10:00:00', new \DateTimeZone('UTC')),
        new \DateTimeImmutable('2025-09-21T11:00:00', new \DateTimeZone('UTC')),
      ),
      'expected_time' => Period::fromDate(
        new \DateTimeImmutable('2025-09-21T11:00:00', new \DateTimeZone('UTC')),
        new \DateTimeImmutable('2025-09-21T12:00:00', new \DateTimeZone('UTC')),
      ),
    ];

    yield 'The preferred time is wrapping a occupied slot, suggestion is just after.' => [
      'occupied_slots' => [
        'foo_server' => [
          '[2025-09-21T10:30:00+00:00, 2025-09-21T11:30:00+00:00[',
        ],
      ],
      'preferred_time' => Period::fromDate(
        new \DateTimeImmutable('2025-09-21T10:00:00', new \DateTimeZone('UTC')),
        new \DateTimeImmutable('2025-09-21T12:00:00', new \DateTimeZone('UTC')),
      ),
      'expected_time' => Period::fromDate(
        new \DateTimeImmutable('2025-09-21T11:30:00', new \DateTimeZone('UTC')),
        new \DateTimeImmutable('2025-09-21T13:30:00', new \DateTimeZone('UTC')),
      ),
    ];

    yield 'A occupied slot is wrapping the preferred time, suggestion is just after.' => [
      'occupied_slots' => [
        'foo_server' => [
          '[2025-09-21T09:30:00+00:00, 2025-09-21T11:30:00+00:00[',
        ],
      ],
      'preferred_time' => Period::fromDate(
        new \DateTimeImmutable('2025-09-21T10:00:00', new \DateTimeZone('UTC')),
        new \DateTimeImmutable('2025-09-21T11:00:00', new \DateTimeZone('UTC')),
      ),
      'expected_time' => Period::fromDate(
        new \DateTimeImmutable('2025-09-21T11:30:00', new \DateTimeZone('UTC')),
        new \DateTimeImmutable('2025-09-21T12:30:00', new \DateTimeZone('UTC')),
      ),
    ];

    yield 'The suggested time is before when the preferred time is blocked by occupied slots on its end date.' => [
      'occupied_slots' => [
        'foo_server' => [
          '[2025-09-21T09:30:00+00:00, 2025-09-21T12:30:00+00:00[',
        ],
      ],
      'preferred_time' => Period::fromDate(
        new \DateTimeImmutable('2025-09-21T10:00:00', new \DateTimeZone('UTC')),
        new \DateTimeImmutable('2025-09-21T11:00:00', new \DateTimeZone('UTC')),
      ),
      'expected_time' => Period::fromDate(
        new \DateTimeImmutable('2025-09-21T08:30:00', new \DateTimeZone('UTC')),
        new \DateTimeImmutable('2025-09-21T09:30:00', new \DateTimeZone('UTC')),
      ),
    ];

    yield 'The suggested time is after when the preferred time is blocked by occupied slots on its start date.' => [
      'occupied_slots' => [
        'foo_server' => [
          '[2025-09-21T08:30:00+00:00, 2025-09-21T11:30:00+00:00[',
        ],
      ],
      'preferred_time' => Period::fromDate(
        new \DateTimeImmutable('2025-09-21T10:00:00', new \DateTimeZone('UTC')),
        new \DateTimeImmutable('2025-09-21T11:00:00', new \DateTimeZone('UTC')),
      ),
      'expected_time' => Period::fromDate(
        new \DateTimeImmutable('2025-09-21T11:30:00', new \DateTimeZone('UTC')),
        new \DateTimeImmutable('2025-09-21T12:30:00', new \DateTimeZone('UTC')),
      ),
    ];

    yield 'The closest possible slot can be the opposite direction (before) if multiple occupied slots are chained.' => [
      'occupied_slots' => [
        'foo_server' => [
          '[2025-09-21T09:00:00+00:00, 2025-09-21T10:15:00+00:00[',
          '[2025-09-21T10:45:00+00:00, 2025-09-21T11:15:00+00:00[',
          '[2025-09-21T11:45:00+00:00, 2025-09-21T12:15:00+00:00[',
        ],
      ],
      'preferred_time' => Period::fromDate(
        new \DateTimeImmutable('2025-09-21T10:00:00', new \DateTimeZone('UTC')),
        new \DateTimeImmutable('2025-09-21T11:00:00', new \DateTimeZone('UTC')),
      ),
      'expected_time' => Period::fromDate(
        new \DateTimeImmutable('2025-09-21T08:00:00', new \DateTimeZone('UTC')),
        new \DateTimeImmutable('2025-09-21T09:00:00', new \DateTimeZone('UTC')),
      ),
    ];

    yield 'The closest possible slot can be the opposite direction (after) if multiple occupied slots are chained.' => [
      'occupied_slots' => [
        'foo_server' => [
          '[2025-09-21T08:45:00+00:00, 2025-09-21T09:15:00+00:00[',
          '[2025-09-21T09:45:00+00:00, 2025-09-21T10:00:00+00:00[',
          '[2025-09-21T10:00:00+00:00, 2025-09-21T11:15:00+00:00[',
        ],
      ],
      'preferred_time' => Period::fromDate(
        new \DateTimeImmutable('2025-09-21T10:00:00', new \DateTimeZone('UTC')),
        new \DateTimeImmutable('2025-09-21T11:00:00', new \DateTimeZone('UTC')),
      ),
      'expected_time' => Period::fromDate(
        new \DateTimeImmutable('2025-09-21T11:15:00', new \DateTimeZone('UTC')),
        new \DateTimeImmutable('2025-09-21T12:15:00', new \DateTimeZone('UTC')),
      ),
    ];

    yield 'Due to exclusive ends, the preferred time is returned even when it lies between two occupied slots with identical start and end times.' => [
      'occupied_slots' => [
        'foo_server' => [
          '[2025-09-21T09:00:00+00:00, 2025-09-21T10:00:00+00:00[',
          '[2025-09-21T11:00:00+00:00, 2025-09-21T12:00:00+00:00[',
        ],
      ],
      'preferred_time' => Period::fromDate(
        new \DateTimeImmutable('2025-09-21T10:00:00', new \DateTimeZone('UTC')),
        new \DateTimeImmutable('2025-09-21T11:00:00', new \DateTimeZone('UTC')),
      ),
      'expected_time' => Period::fromDate(
        new \DateTimeImmutable('2025-09-21T10:00:00', new \DateTimeZone('UTC')),
        new \DateTimeImmutable('2025-09-21T11:00:00', new \DateTimeZone('UTC')),
      ),
    ];

    yield 'Timezone passed to the preferred time is preserved in the suggestion.' => [
      'occupied_slots' => [
        'foo_server' => [
          '[2025-09-21T10:30:00+00:00, 2025-09-21T12:00:00+00:00[',
        ],
      ],
      'preferred_time' => Period::fromDate(
        new \DateTimeImmutable('2025-09-21T10:00:00', new \DateTimeZone('Europe/Brussels')),
        new \DateTimeImmutable('2025-09-21T11:00:00', new \DateTimeZone('Europe/Brussels')),
      ),
      'expected_time' => Period::fromDate(
        new \DateTimeImmutable('2025-09-21T10:00:00', new \DateTimeZone('Europe/Brussels')),
        new \DateTimeImmutable('2025-09-21T11:00:00', new \DateTimeZone('Europe/Brussels')),
      ),
    ];

    yield 'The preferred time is outside the time window.' => [
      'occupied_slots' => [],
      'preferred_time' => Period::fromDate(
        new \DateTimeImmutable('2025-09-23T10:00:00', new \DateTimeZone('UTC')),
        new \DateTimeImmutable('2025-09-23T11:00:00', new \DateTimeZone('UTC')),
      ),
      'expected_time' => NULL,
      'exception' => [
        'class' => \InvalidArgumentException::class,
        'message' => 'The preferred time is not fully contained in the specified time window.',
      ],
    ];

    yield 'The preferred time is partially outside the time window.' => [
      'occupied_slots' => [],
      'preferred_time' => Period::fromDate(
        new \DateTimeImmutable('2025-09-21T22:00:00', new \DateTimeZone('UTC')),
        new \DateTimeImmutable('2025-09-22T04:00:00', new \DateTimeZone('UTC')),
      ),
      'expected_time' => NULL,
      'exception' => [
        'class' => \InvalidArgumentException::class,
        'message' => 'The preferred time is not fully contained in the specified time window.',
      ],
    ];

    yield 'The preferred time abuts the time window.' => [
      'occupied_slots' => [],
      'preferred_time' => Period::fromDate(
        new \DateTimeImmutable('2025-09-21T00:00:00', new \DateTimeZone('UTC')),
        new \DateTimeImmutable('2025-09-22T00:00:00', new \DateTimeZone('UTC')),
      ),
      'expected_time' => Period::fromDate(
        new \DateTimeImmutable('2025-09-21T00:00:00', new \DateTimeZone('UTC')),
        new \DateTimeImmutable('2025-09-22T00:00:00', new \DateTimeZone('UTC')),
      ),
    ];

  }

}
