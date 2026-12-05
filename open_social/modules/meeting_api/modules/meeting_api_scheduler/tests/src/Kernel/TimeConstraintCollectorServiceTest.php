<?php

declare(strict_types=1);

namespace Drupal\Tests\meeting_api_scheduler\Kernel;

use Drupal\KernelTests\KernelTestBase;
use Drupal\meeting_api\Entity\Server;
use Drupal\meeting_api_scheduler\Entity\TimeConstraint;
use Drupal\meeting_api_scheduler\Service\EntityTimeConstraintCollector;
use Drupal\meeting_api_scheduler\Service\TimeConstraintManager;
use Drupal\meeting_api_scheduler\ValueObject\MeetingRequest;
use Drupal\meeting_api_scheduler_test\StateBasedCollector;
use League\Period\Period;

/**
 * Tests collector services.
 *
 * @group meeting_api_scheduler
 */
final class TimeConstraintCollectorServiceTest extends KernelTestBase {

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
    Server::create([
      'id' => 'bar_server',
      'label' => 'Bar server',
      'backend' => 'bar',
    ])->save();

    TimeConstraint::create([
      'id' => 'simple_constraint',
      'label' => 'Simple constraint',
      'server_id' => 'foo_server',
      'plugin_id' => 'simple_plugin',
      'plugin_config' => [],
    ])->save();
    TimeConstraint::create([
      'id' => 'no_forms_constraint',
      'label' => 'No form constraint',
      'server_id' => 'foo_server',
      'plugin_id' => 'simple_no_forms',
      'plugin_config' => [],
    ])->save();
    TimeConstraint::create([
      'id' => 'another_simple_constraint',
      'label' => 'Another Simple constraint',
      'server_id' => 'bar_server',
      'plugin_id' => 'another_simple_plugin',
      'plugin_config' => [],
    ])->save();

    \Drupal::state()->set(StateBasedCollector::STATE_KEY, [
      'foo_server' => [
        // A meeting from 12:00 to 18:00.
        '[2025-08-25T12:00:00+00:00, 2025-08-25T18:00:00+00:00]',
      ],
    ]);
  }

  /**
   * Tests collect method from the main collector service.
   */
  public function testCollect(): void {
    $meeting_request = new MeetingRequest(
      startTime: new \DateTimeImmutable('2025-08-25'),
      endTime: new \DateTimeImmutable('2025-08-26'),
      attendeesCount: 0,
      serverId: 'foo_server',
      meetingId: '2'
    );

    $service = $this->container->get(TimeConstraintManager::class);
    $periods = $service->collect($meeting_request)->toList();
    // The collector service gathers all the collectors, sorting and merging
    // overlapping time intervals.
    // Timezone uses Australia/Sydney by default in tests, when none is passed.
    $this->assertEquals([
      '[2025-08-25T10:00:00+10:00, 2025-08-25T11:00:00+10:00]',
      '[2025-08-25T12:00:00+00:00, 2025-08-26T00:00:00+10:00[',
    ], array_map(self::periodToBourbaki(...), $periods));

    // Request a specific time slot: from 10:30 to 14:00.
    $periods = $service->collect(new MeetingRequest(
      startTime: new \DateTimeImmutable('2025-08-25 10:30:00'),
      endTime: new \DateTimeImmutable('2025-08-25 14:00:00'),
      attendeesCount: 0,
      serverId: 'foo_server',
      meetingId: '2'
    ))->toList();
    $this->assertEquals([
      '[2025-08-25T10:30:00+10:00, 2025-08-25T11:00:00+10:00]',
    ], array_map(self::periodToBourbaki(...), $periods));

    // Use a specific timezone for the request.
    $periods = $service->collect(new MeetingRequest(
      startTime: \DateTimeImmutable::createFromFormat(\DateTimeInterface::ATOM, '2025-08-26T00:00:00+02:00'),
      endTime: \DateTimeImmutable::createFromFormat(\DateTimeInterface::ATOM, '2025-08-27T00:00:00+02:00'),
      attendeesCount: 0,
      serverId: 'foo_server',
      meetingId: '2'
    ))->toList();
    $this->assertEquals([
      '[2025-08-26T10:00:00+10:00, 2025-08-26T10:15:00+10:00]',
    ], array_map(self::periodToBourbaki(...), $periods));
  }

  /**
   * Tests collect method from the entity collector service.
   */
  public function testEntityCollect(): void {
    $meeting_request = new MeetingRequest(
      startTime: new \DateTimeImmutable('2025-08-25'),
      endTime: new \DateTimeImmutable('2025-08-26'),
      attendeesCount: 0,
      serverId: 'foo_server',
    );

    $entities_service = $this->container->get(EntityTimeConstraintCollector::class);
    $periods = $entities_service->collect($meeting_request)->toList();
    // Entity collector retrieves all blocked times without sorting and merging.
    $this->assertEquals([
      '[2025-08-25T10:00:00+10:00, 2025-08-25T10:15:00+10:00]',
      '[2025-08-26T10:00:00+10:00, 2025-08-26T10:15:00+10:00]',
      '[2025-08-27T10:00:00+10:00, 2025-08-27T10:15:00+10:00]',
      '[2025-08-28T10:00:00+10:00, 2025-08-28T10:15:00+10:00]',
      '[2025-08-29T10:00:00+10:00, 2025-08-29T10:15:00+10:00]',
      '[2025-08-25T10:00:00+10:00, 2025-08-25T10:30:00+10:00]',
      '[2025-08-25T10:00:00+10:00, 2025-08-25T10:30:00+10:00]',
      '[2025-08-25T10:30:00+10:00, 2025-08-25T11:00:00+10:00]',
    ], array_map(fn(Period $p) => $p->toBourbaki(\DateTimeInterface::ATOM), $periods));
  }

  /**
   * Helper method to format a period to Bourbaki in a descriptive format.
   *
   * @param \League\Period\Period $period
   *   The period.
   *
   * @return string
   *   The string representation of the period, using \DateTimeInterface::ATOM.
   */
  public static function periodToBourbaki(Period $period): string {
    return $period->toBourbaki(\DateTimeInterface::ATOM);
  }

}
