<?php

declare(strict_types=1);

namespace Drupal\meeting_api_scheduler\Service;

use Drupal\Core\Entity\EntityTypeManagerInterface;
use Drupal\meeting_api\MeetingEntityInterface;
use Drupal\meeting_api\ServerInterface;
use Drupal\meeting_api_scheduler\Contract\SlotsCollectorInterface;
use Drupal\meeting_api_scheduler\Contract\SoftReservationManagerInterface;
use Drupal\meeting_api_scheduler\Traits\SlotsTrait;
use Drupal\meeting_api_scheduler\ValueObject\MeetingRequest;
use League\Period\Period;

/**
 * Soft reservation slot collector.
 */
final class SoftReservationSlotCollector implements SlotsCollectorInterface {

  use SlotsTrait;

  /**
   * {@inheritdoc}
   */
  public function __construct(
    protected readonly EntityTypeManagerInterface $entityTypeManager,
    protected readonly SoftReservationManagerInterface $softReservationManager,
  ) {}

  /**
   * {@inheritDoc}
   */
  public function getSlots(MeetingRequest $meeting_request): array {
    $server = $this->entityTypeManager->getStorage('meeting_api_server')->load($meeting_request->serverId);
    assert($server instanceof ServerInterface);
    $soft_reservations = $this->softReservationManager->getServerReservations($server, $meeting_request->startTime, $meeting_request->endTime);
    $period = Period::fromDate($meeting_request->startTime, $meeting_request->endTime);

    $request_meeting_uuid = NULL;
    if ($meeting_request->meetingId !== NULL) {
      $request_meeting = $this->entityTypeManager->getStorage('meeting_api_meeting')->load($meeting_request->meetingId);
      assert($request_meeting instanceof MeetingEntityInterface);
      $request_meeting_uuid = $request_meeting->uuid();
    }

    $slots = [];
    foreach ($soft_reservations as $soft_reservation) {
      // Exclude possible reservation being edited.
      if ($soft_reservation['uuid'] === $request_meeting_uuid) {
        continue;
      }

      $reservation_period = Period::fromDate(
        new \DateTimeImmutable('@' . $soft_reservation['start_date'], new \DateTimeZone('UTC')),
        new \DateTimeImmutable('@' . $soft_reservation['end_date'], new \DateTimeZone('UTC')),
      );

      // Again we check that the periods overlaps for the sake of it.
      if (!$reservation_period->overlaps($period)) {
        continue;
      }

      $overlap = $reservation_period->intersect($period);
      $slots = array_merge($slots, $this->buildSlot($overlap->startDate, $overlap->endDate, (int) $soft_reservation['attendees_number']));
    }

    return $slots;
  }

}
