<?php

declare(strict_types=1);

namespace Drupal\Tests\meeting_api_scheduler\Kernel;

use Drupal\Component\Datetime\TimeInterface;
use Drupal\KernelTests\KernelTestBase;
use Drupal\Tests\meeting_api_scheduler\Traits\SoftReservationsTableTrait;

/**
 * Tests the soft reservations clean up on cron execution.
 *
 * @group meeting_api_scheduler
 */
final class CronCleanUpTest extends KernelTestBase {

  use SoftReservationsTableTrait;

  /**
   * {@inheritdoc}
   */
  protected static $modules = [
    'system',
    'meeting_api_scheduler',
  ];

  /**
   * {@inheritdoc}
   */
  protected function setUp(): void {
    parent::setUp();

    $this->installSchema('meeting_api_scheduler', ['meeting_api_scheduler_soft_reservations']);
  }

  /**
   * Tests clean up on cron run.
   */
  public function testCronCleanUp(): void {
    $time_mock = $this->createMock(TimeInterface::class);
    $time_mock->method('getRequestTime')->willReturn(10000);
    $this->container->set('datetime.time', $time_mock);

    // Test data.
    $data = [
      // A reservation with a newer expiration than the current request time.
      [
        'uuid' => '3',
        'server_id' => 'foo_server',
        'user_id' => '1',
        'expiration' => '15000',
        'start_date' => '0',
        'end_date' => '0',
        'attendees_number' => '0',
      ],
      // A reservation with the same expiration as the current request time.
      [
        'uuid' => '2',
        'server_id' => 'foo_server',
        'user_id' => '1',
        'expiration' => '10000',
        'start_date' => '0',
        'end_date' => '0',
        'attendees_number' => '0',
      ],
      // A reservation with an older expiration than the current request time.
      [
        'uuid' => '1',
        'server_id' => 'foo_server',
        'user_id' => '1',
        'expiration' => '5000',
        'start_date' => '0',
        'end_date' => '0',
        'attendees_number' => '0',
      ],
    ];
    array_walk($data, [$this, 'addReservation'], $data);

    // The values are in the table.
    $this->assertEquals($data, $this->getAllReservations());

    // Run cron to trigger the cleanup.
    $this->container->get('cron')->run();
    $this->assertEquals([
      // A reservation with a newer expiration than the current request time.
      [
        'uuid' => '3',
        'server_id' => 'foo_server',
        'user_id' => '1',
        'expiration' => '15000',
        'start_date' => '0',
        'end_date' => '0',
        'attendees_number' => '0',
      ],
      // A reservation with the same expiration as the current request time.
      [
        'uuid' => '2',
        'server_id' => 'foo_server',
        'user_id' => '1',
        'expiration' => '10000',
        'start_date' => '0',
        'end_date' => '0',
        'attendees_number' => '0',
      ],
    ], $this->getAllReservations());
  }

}
