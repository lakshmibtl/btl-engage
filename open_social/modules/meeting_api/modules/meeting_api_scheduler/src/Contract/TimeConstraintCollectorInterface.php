<?php

declare(strict_types=1);

namespace Drupal\meeting_api_scheduler\Contract;

use Drupal\meeting_api_scheduler\ValueObject\MeetingRequest;
use League\Period\Sequence;

/**
 * Interface for time constraint collectors.
 */
interface TimeConstraintCollectorInterface {

  /**
   * Collects all the blocked times for a given meeting request.
   *
   * @param \Drupal\meeting_api_scheduler\ValueObject\MeetingRequest $meeting_request
   *   The meeting request.
   *
   * @return \League\Period\Sequence
   *   List of blocked time intervals.
   */
  public function collect(MeetingRequest $meeting_request): Sequence;

}
