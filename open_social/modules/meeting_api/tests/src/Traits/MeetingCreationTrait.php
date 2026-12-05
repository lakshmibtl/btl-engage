<?php

declare(strict_types=1);

namespace Drupal\Tests\meeting_api\Traits;

use Drupal\meeting_api\Entity\Meeting;
use Drupal\meeting_api\MeetingEntityInterface;

/**
 * Methods that handle meeting creation.
 */
trait MeetingCreationTrait {

  /**
   * Helper function to create a meeting.
   *
   * @param string $label
   *   The label of the meeting.
   * @param string $bundle
   *   The bundle for the meeting.
   * @param string $start_date
   *   The start date of the meeting.
   * @param string $end_date
   *   The start date of the meeting.
   * @param string $timezone
   *   The timezone for the dates.
   * @param int $attendees
   *   The number of maximum attendees.
   *
   * @return \Drupal\meeting_api\MeetingEntityInterface
   *   The created meeting.
   */
  protected function createMeeting(string $label, string $bundle, string $start_date, string $end_date, string $timezone, int $attendees): MeetingEntityInterface {
    $meeting = Meeting::create([
      'label' => $label,
      'bundle' => $bundle,
      'status' => 1,
      'max_attendees' => $attendees,
      'datetime' => [
        'value' => $start_date,
        'end_value' => $end_date,
        'timezone' => $timezone,
      ],
      'backend_settings' => [],
    ]);
    $meeting->save();

    return $meeting;
  }

}
