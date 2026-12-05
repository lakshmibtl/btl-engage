<?php

declare(strict_types=1);

namespace Drupal\meeting_api_scheduler\Contract;

use Drupal\meeting_api_scheduler\ValueObject\MeetingRequest;
use League\Period\Period;

/**
 * Interface for services that suggest a time slot given a meeting request.
 */
interface TimeslotSuggesterInterface {

  /**
   * Suggests an available time slot inside a time window of a server.
   *
   * @param \Drupal\meeting_api_scheduler\ValueObject\MeetingRequest $time_window
   *   The time window.
   * @param \DateTimeImmutable $preferred_time_start
   *   The preferred start time for the slot.
   * @param \DateTimeImmutable $preferred_time_end
   *   The preferred end time for the slot.
   *
   * @return \League\Period\Period|null
   *   The suggested time slot, or NULL if no slot available found.
   */
  public function suggestSlot(MeetingRequest $time_window, \DateTimeImmutable $preferred_time_start, \DateTimeImmutable $preferred_time_end): ?Period;

}
