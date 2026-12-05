<?php

declare(strict_types=1);

namespace Drupal\Tests\meeting_api_scheduler\Traits;

use Drupal\meeting_api\Entity\Meeting;
use Drupal\meeting_api_scheduler\Contract\SoftReservationManagerInterface;
use Drupal\meeting_api_scheduler\ValueObject\MeetingRequest;
use Drupal\Tests\meeting_api\Traits\MeetingCreationTrait;
use Drupal\user\Entity\User;

/**
 * Trait with helper methods to create any kind of reservation.
 */
trait ReservationsCreationTrait {

  use MeetingCreationTrait;
  use SoftReservationsTableTrait;

  /**
   * Creates meetings.
   *
   * @param array $meetings
   *   The data to use for the meeting creation.
   */
  protected function createMeetings(array $meetings): void {
    foreach ($meetings as $meeting) {
      $this->createMeeting(
       label: $this->randomMachineName(),
       bundle: $meeting['type'],
       start_date: $meeting['start_date'],
       end_date: $meeting['end_date'],
       timezone: $meeting['timezone'],
       attendees: $meeting['attendees'],
      );
    }
  }

  /**
   * Creates soft reservations.
   *
   * @param array $reservations
   *   The data to use for the soft reservation creation.
   */
  protected function createSoftReservations(array $reservations): void {
    $user = User::load(2);
    $soft_reservation_manager = \Drupal::service(SoftReservationManagerInterface::class);
    foreach ($reservations as $i => $reservation) {
      $soft_reservation_manager->reserve(
        meeting_request: new MeetingRequest(
          new \DateTimeImmutable($reservation['start_date'], new \DateTimeZone($reservation['timezone'])),
          new \DateTimeImmutable($reservation['end_date'], new \DateTimeZone($reservation['timezone'])),
          $reservation['attendees'],
          $reservation['type'],
        ),
        user: $user,
        uuid: isset($reservation['referenced_meeting']) ? Meeting::load($reservation['referenced_meeting'])->uuid() : "uuid-$i",
        // Add a standard ttl to avoid expired reservations.
        ttl: 100,
      );
    }

    // We make sure reservations don't override each other and the expected
    // total is created.
    // This is and edge case, but we make sure we don't have false positives
    // in case a reservation that should not be in the expected_slots is
    // excluded because of upsert operation.
    $this->assertSameSize($reservations, $this->getAllReservations());
  }

}
