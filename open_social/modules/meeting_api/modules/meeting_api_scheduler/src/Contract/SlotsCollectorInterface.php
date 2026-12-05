<?php

declare(strict_types=1);

namespace Drupal\meeting_api_scheduler\Contract;

use Drupal\meeting_api_scheduler\ValueObject\MeetingRequest;

/**
 * Interface for slot collectors.
 */
interface SlotsCollectorInterface {

  /**
   * Gets the slots for a given meeting request in a period of time.
   *
   * @param \Drupal\meeting_api_scheduler\ValueObject\MeetingRequest $meeting_request
   *   The meeting request.
   *
   * @return array
   *   The collected slots.
   */
  public function getSlots(MeetingRequest $meeting_request): array;

}
