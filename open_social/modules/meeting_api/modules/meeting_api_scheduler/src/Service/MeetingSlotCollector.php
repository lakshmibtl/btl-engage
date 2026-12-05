<?php

declare(strict_types=1);

namespace Drupal\meeting_api_scheduler\Service;

use Drupal\Core\Entity\EntityTypeManagerInterface;
use Drupal\datetime\Plugin\Field\FieldType\DateTimeItemInterface;
use Drupal\datetime_range_timezone\Plugin\Field\FieldType\DateRangeTimezone;
use Drupal\meeting_api_scheduler\Contract\SlotsCollectorInterface;
use Drupal\meeting_api_scheduler\Traits\SlotsTrait;
use Drupal\meeting_api_scheduler\ValueObject\MeetingRequest;
use League\Period\Period;

/**
 * Meeting slot collector.
 */
final class MeetingSlotCollector implements SlotsCollectorInterface {

  use SlotsTrait;

  /**
   * {@inheritdoc}
   */
  public function __construct(
    protected readonly EntityTypeManagerInterface $entityTypeManager,
  ) {}

  /**
   * {@inheritDoc}
   */
  public function getSlots(MeetingRequest $meeting_request): array {
    $period = Period::fromDate($meeting_request->startTime, $meeting_request->endTime);
    $meetings = $this->getMeetingsInPeriod($meeting_request, $period);

    $slots = [];
    foreach ($meetings as $meeting) {
      $meeting_attendees = (int) $meeting->get('max_attendees')->value;
      $meeting_datetime = $meeting->get('datetime')->first();
      assert($meeting_datetime instanceof DateRangeTimezone);

      // All dates are UTC here, as they were stored in that format.
      $meeting_period = Period::fromDate(
        $meeting_datetime->start_date->getPhpDateTime(),
        $meeting_datetime->end_date->getPhpDateTime(),
      );

      // We make sure the meeting is part of the period.
      // Calling intersect will throw an exception for out of range periods.
      // This could happen because of query conditions and non-inclusive ends.
      // E.g.: A meeting that starts when other ends.
      if (!$meeting_period->overlaps($period)) {
        continue;
      }

      $overlap = $meeting_period->intersect($period);
      $slots = array_merge($slots, $this->buildSlot($overlap->startDate, $overlap->endDate, $meeting_attendees));
    }

    return $slots;
  }

  /**
   * Retrieves meetings in a period of time.
   *
   * @param \Drupal\meeting_api_scheduler\ValueObject\MeetingRequest $meeting_request
   *   The meeting request.
   * @param \League\Period\Period $period
   *   The period to look for meetings.
   *
   * @return list<\Drupal\meeting_api\Entity\Meeting>
   *   The meeting entities.
   */
  protected function getMeetingsInPeriod(MeetingRequest $meeting_request, Period $period): array {
    $meeting_storage = $this->entityTypeManager->getStorage('meeting_api_meeting');

    $meeting_types = $this->entityTypeManager->getStorage('meeting_api_meeting_type')->getQuery()
      ->accessCheck(FALSE)
      ->condition('server_id', $meeting_request->serverId)
      ->execute();

    if (empty($meeting_types)) {
      return [];
    }

    // Helper function to convert the passed dates to the storage format and
    // timezone.
    $storage_timezone = new \DateTimeZone(DateTimeItemInterface::STORAGE_TIMEZONE);
    $fn_date_to_storage = static fn (\DateTimeImmutable $date): string => $date->setTimezone($storage_timezone)->format(DateTimeItemInterface::DATETIME_STORAGE_FORMAT);

    // Gather all meetings.
    // Meeting must be in the same server and with attendees.
    // @todo Should we check meeting status?
    $query = $meeting_storage->getQuery()
      ->accessCheck(FALSE)
      ->condition('bundle', array_keys($meeting_types), 'IN')
      ->condition('datetime.value', $fn_date_to_storage($period->endDate), '<=')
      ->condition('datetime.end_value', $fn_date_to_storage($period->startDate), '>=');
    // Avoid meeting time for edited meetings.
    if ($meeting_request->meetingId !== NULL) {
      $query->condition('id', $meeting_request->meetingId, '<>');
    }

    $meeting_ids = $query->execute();
    if (empty($meeting_ids)) {
      return [];
    }

    return $meeting_storage->loadMultiple($meeting_ids);
  }

}
