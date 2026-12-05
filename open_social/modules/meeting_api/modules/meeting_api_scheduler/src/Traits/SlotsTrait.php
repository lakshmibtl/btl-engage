<?php

declare(strict_types=1);

namespace Drupal\meeting_api_scheduler\Traits;

use Drupal\meeting_api\MeetingInterface;

/**
 * Trait with helper functions to handle slots.
 *
 * @todo Create a class for slots.
 */
trait SlotsTrait {

  /**
   * Builds a slot.
   *
   * @param \DateTimeInterface $start_date
   *   The start date.
   * @param \DateTimeInterface $end_date
   *   The end date.
   * @param int $attendees
   *   The attendees for that period.
   *
   * @return array
   *   The build slot.
   */
  protected function buildSlot(\DateTimeInterface $start_date, \DateTimeInterface $end_date, int $attendees): array {
    // This allows to set unlimited attendees while keeping the indicator for
    // the start and end of the meeting.
    if ($attendees === MeetingInterface::ATTENDEES_UNLIMITED) {
      $attendees = INF;
    }
    // Add start/end slots (treat end as exclusive). Positive number of
    // attendees sets a start of a meeting, negative is for the end. Weight will
    // be used for sorting.
    return [
      [
        'date' => $start_date,
        'attendees' => +$attendees,
        'weight' => 1,
      ],
      [
        'date' => $end_date,
        'attendees' => -$attendees,
        'weight' => 2,
      ],
    ];
  }

}
