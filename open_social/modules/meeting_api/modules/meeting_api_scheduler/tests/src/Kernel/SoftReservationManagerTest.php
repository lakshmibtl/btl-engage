<?php

declare(strict_types=1);

namespace Drupal\Tests\meeting_api_scheduler\Kernel;

use Drupal\Component\Datetime\TimeInterface;
use Drupal\KernelTests\KernelTestBase;
use Drupal\meeting_api\Entity\MeetingType;
use Drupal\meeting_api\Entity\Server;
use Drupal\meeting_api_scheduler\Contract\SoftReservationManagerInterface;
use Drupal\meeting_api_scheduler\Exception\ReservationAcquiringException;
use Drupal\meeting_api_scheduler\Exception\ReservationNotFoundException;
use Drupal\meeting_api_scheduler\ValueObject\MeetingRequest;
use Drupal\Tests\meeting_api\Traits\MeetingCreationTrait;
use Drupal\Tests\meeting_api_scheduler\Traits\SoftReservationsTableTrait;
use Drupal\Tests\user\Traits\UserCreationTrait;

/**
 * Tests the soft reservation manager service.
 *
 * @group meeting_api_scheduler
 */
final class SoftReservationManagerTest extends KernelTestBase {

  use UserCreationTrait;
  use MeetingCreationTrait;
  use SoftReservationsTableTrait;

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

    $time_mock = $this->createMock(TimeInterface::class);
    $time_mock->method('getRequestTime')->willReturnCallback([$this, 'getTime']);
    $this->container->set('datetime.time', $time_mock);
  }

  /**
   * Returns a greater time value each time the method is called.
   *
   * @return int
   *   The time.
   */
  public function getTime(): int {
    // Starts from: 2025-10-03 00:00:00.
    static $time = 1759442400;
    $time++;

    return $time;
  }

  /**
   * Tests the service methods.
   */
  public function testServiceMethods(): void {
    // Test data.
    $server = Server::create([
      'id' => 'foo_server',
      'label' => 'Foo server',
      'backend' => 'foo',
    ]);
    $server->save();
    $another_server = Server::create([
      'id' => 'bar_server',
      'label' => 'Bar server',
      'backend' => 'bar',
    ]);
    $another_server->save();

    $user = $this->createUser();

    MeetingType::create([
      'id' => 'foo_type',
      'label' => 'Foo type',
      'server_id' => 'foo_server',
    ])->save();

    $meeting = $this->createMeeting(
      label: 'Fancy meeting',
      bundle: 'foo_type',
      start_date: '2025-09-11T01:00:00',
      end_date: '2025-09-11T02:00:00',
      timezone: 'UTC',
      attendees: 75
    );

    /** @var \Drupal\meeting_api_scheduler\Contract\SoftReservationManagerInterface $service */
    $service = \Drupal::service(SoftReservationManagerInterface::class);

    // Test that there are no entries yet.
    $this->assertEmpty($this->getAllReservations());

    // Test add reservation without meeting.
    $service->reserve(
      new MeetingRequest(
        serverId: 'foo_server',
        // Set a different timezone: Brussels (UTC+02:00 summer time).
        startTime: new \DateTimeImmutable('2025-10-01 02:00:00', new \DateTimeZone('Europe/Brussels')),
        endTime: new \DateTimeImmutable('2025-10-02 02:00:00', new \DateTimeZone('Europe/Brussels')),
        attendeesCount: 10,
      ),
      user: $user,
      uuid: 'uuid-1',
      ttl: 0,
    );
    $this->assertEquals([
      [
        'uuid' => 'uuid-1',
        'server_id' => $server->id(),
        'user_id' => $user->id(),
        // Values stored are UTC meaning that we have two hours less.
        'start_date' => (string) (new \DateTimeImmutable('2025-10-01 00:00:00', new \DateTimeZone('UTC')))->getTimestamp(),
        'end_date' => (string) (new \DateTimeImmutable('2025-10-02 00:00:00', new \DateTimeZone('UTC')))->getTimestamp(),
        'expiration' => '1759442406',
        'attendees_number' => '10',
      ],
    ], $this->getAllReservations());

    // Test add reservation with meeting.
    $service->reserve(
       new MeetingRequest(
        serverId: 'foo_server',
        startTime: new \DateTimeImmutable('2025-10-03 00:00:00'),
        endTime: new \DateTimeImmutable('2025-10-04 00:00:00'),
        attendeesCount: 100,
        meetingId: $meeting->id(),
      ),
      user: $user,
      uuid: $meeting->uuid(),
      ttl: 10,
    );
    $this->assertEquals([
      [
        'uuid' => $meeting->uuid(),
        'server_id' => $server->id(),
        'user_id' => $user->id(),
        'start_date' => (string) (new \DateTimeImmutable('2025-10-03 00:00:00'))->getTimestamp(),
        'end_date' => (string) (new \DateTimeImmutable('2025-10-04 00:00:00'))->getTimestamp(),
        'expiration' => '1759442417',
        'attendees_number' => '100',
      ],
      [
        'uuid' => 'uuid-1',
        'server_id' => $server->id(),
        'user_id' => $user->id(),
        'start_date' => (string) (new \DateTimeImmutable('2025-10-01 00:00:00', new \DateTimeZone('UTC')))->getTimestamp(),
        'end_date' => (string) (new \DateTimeImmutable('2025-10-02 00:00:00', new \DateTimeZone('UTC')))->getTimestamp(),
        'expiration' => '1759442406',
        'attendees_number' => '10',
      ],
    ], $this->getAllReservations());

    // Test the get server reservations.
    $service->reserve(
      new MeetingRequest(
        serverId: 'foo_server',
        startTime: new \DateTimeImmutable('2025-10-01 00:00:00', new \DateTimeZone('UTC')),
        endTime: new \DateTimeImmutable('2025-10-02 00:00:00', new \DateTimeZone('UTC')),
        attendeesCount: 150,
        meetingId: $meeting->id(),
      ),
      user: $user,
      uuid: 'uuid-2',
      ttl: 1000,
    );
    $this->assertEquals([
      // Reservation in range and not expired.
      [
        'uuid' => 'uuid-2',
        'server_id' => $server->id(),
        'user_id' => $user->id(),
        'start_date' => (string) (new \DateTimeImmutable('2025-10-01 00:00:00', new \DateTimeZone('UTC')))->getTimestamp(),
        'end_date' => (string) (new \DateTimeImmutable('2025-10-02 00:00:00', new \DateTimeZone('UTC')))->getTimestamp(),
        'expiration' => '1759443408',
        'attendees_number' => '150',
      ],
      // Reservation out of range.
      [
        'uuid' => $meeting->uuid(),
        'server_id' => $server->id(),
        'user_id' => $user->id(),
        'start_date' => (string) (new \DateTimeImmutable('2025-10-03 00:00:00'))->getTimestamp(),
        'end_date' => (string) (new \DateTimeImmutable('2025-10-04 00:00:00'))->getTimestamp(),
        'expiration' => '1759442417',
        'attendees_number' => '100',
      ],
      // Reservation expired.
      [
        'uuid' => 'uuid-1',
        'server_id' => $server->id(),
        'user_id' => $user->id(),
        'start_date' => (string) (new \DateTimeImmutable('2025-10-01 00:00:00', new \DateTimeZone('UTC')))->getTimestamp(),
        'end_date' => (string) (new \DateTimeImmutable('2025-10-02 00:00:00', new \DateTimeZone('UTC')))->getTimestamp(),
        'expiration' => '1759442406',
        'attendees_number' => '10',
      ],
    ], $this->getAllReservations());

    $this->assertEquals([
      [
        'uuid' => 'uuid-2',
        'server_id' => $server->id(),
        'user_id' => $user->id(),
        'start_date' => (string) (new \DateTimeImmutable('2025-10-01 00:00:00', new \DateTimeZone('UTC')))->getTimestamp(),
        'end_date' => (string) (new \DateTimeImmutable('2025-10-02 00:00:00', new \DateTimeZone('UTC')))->getTimestamp(),
        'expiration' => '1759443408',
        'attendees_number' => '150',
      ],
    ], $service->getServerReservations(
      server: $server,
      start_date: new \DateTimeImmutable('2025-10-01 00:00:00'),
      end_date:  new \DateTimeImmutable('2025-10-02 01:00:00'),
    ));

    // Test update reservation.
    $service->reserve(
      new MeetingRequest(
        startTime: new \DateTimeImmutable('2025-10-02 00:00:00'),
        endTime: new \DateTimeImmutable('2025-10-02 12:00:00'),
        attendeesCount: 50,
        serverId: 'foo_server',
        meetingId: $meeting->id(),
      ),
      uuid: 'uuid-1',
      user: $user,
      ttl: 0,
    );
    $this->assertEquals([
       [
         'uuid' => 'uuid-2',
         'server_id' => $server->id(),
         'user_id' => $user->id(),
         'start_date' => (string) (new \DateTimeImmutable('2025-10-01 00:00:00', new \DateTimeZone('UTC')))->getTimestamp(),
         'end_date' => (string) (new \DateTimeImmutable('2025-10-02 00:00:00', new \DateTimeZone('UTC')))->getTimestamp(),
         'expiration' => '1759443408',
         'attendees_number' => '150',
       ],
       [
         'uuid' => $meeting->uuid(),
         'server_id' => $server->id(),
         'user_id' => $user->id(),
         'start_date' => (string) (new \DateTimeImmutable('2025-10-03 00:00:00'))->getTimestamp(),
         'end_date' => (string) (new \DateTimeImmutable('2025-10-04 00:00:00'))->getTimestamp(),
         'expiration' => '1759442417',
         'attendees_number' => '100',
       ],
       [
         'uuid' => 'uuid-1',
         'server_id' => $server->id(),
         'user_id' => $user->id(),
         'start_date' => (string) (new \DateTimeImmutable('2025-10-02 00:00:00'))->getTimestamp(),
         'end_date' => (string) (new \DateTimeImmutable('2025-10-02 12:00:00'))->getTimestamp(),
         'expiration' => '1759442410',
         'attendees_number' => '50',
       ],
    ], $this->getAllReservations());

    // Test delete reservation.
    $service->remove(
      uuid: 'uuid-1',
      server: $server,
      user: $user,
    );
    $this->assertEquals([
      [
        'uuid' => 'uuid-2',
        'server_id' => $server->id(),
        'user_id' => $user->id(),
        'start_date' => (string) (new \DateTimeImmutable('2025-10-01 00:00:00', new \DateTimeZone('UTC')))->getTimestamp(),
        'end_date' => (string) (new \DateTimeImmutable('2025-10-02 00:00:00', new \DateTimeZone('UTC')))->getTimestamp(),
        'expiration' => '1759443408',
        'attendees_number' => '150',
      ],
      [
        'uuid' => $meeting->uuid(),
        'server_id' => $server->id(),
        'user_id' => $user->id(),
        'start_date' => (string) (new \DateTimeImmutable('2025-10-03 00:00:00'))->getTimestamp(),
        'end_date' => (string) (new \DateTimeImmutable('2025-10-04 00:00:00'))->getTimestamp(),
        'expiration' => '1759442417',
        'attendees_number' => '100',
      ],
    ], $this->getAllReservations());
  }

  /**
   * Passing a negative number will throw an exception.
   */
  public function testAddReservationInvalidThresholdException(): void {
    // Test data.
    $server = Server::create([
      'id' => 'foo_server',
      'label' => 'Foo server',
      'backend' => 'foo',
    ]);
    $server->save();
    $user = $this->createUser();

    /** @var \Drupal\meeting_api_scheduler\Contract\SoftReservationManagerInterface $service */
    $service = \Drupal::service(SoftReservationManagerInterface::class);

    $this->expectExceptionMessage('Negative numbers for TTL are not allowed.');
    $this->expectException(ReservationAcquiringException::class);

    $service->reserve(
      new MeetingRequest(
        startTime: new \DateTimeImmutable('2025-10-03 00:00:00'),
        endTime: new \DateTimeImmutable('2025-10-04 00:00:00'),
        attendeesCount: 10,
        serverId: 'foo_server',
      ),
      user: $user,
      uuid: 'uuid-1',
      ttl: -1
    );
  }

  /**
   * Removing a non-existing reservation will throw an exception.
   */
  public function testRemoveNotFoundException(): void {
    // Test data.
    $server = Server::create([
      'id' => 'foo_server',
      'label' => 'Foo server',
      'backend' => 'foo',
    ]);
    $server->save();
    $user = $this->createUser();

    /** @var \Drupal\meeting_api_scheduler\Contract\SoftReservationManagerInterface $service */
    $service = \Drupal::service(SoftReservationManagerInterface::class);

    $this->expectExceptionMessage('Reservation not found.');
    $this->expectException(ReservationNotFoundException::class);

    $service->remove(
      uuid: '1',
      server: $server,
      user: $user,
    );
  }

}
