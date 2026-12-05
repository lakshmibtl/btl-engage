<?php

declare(strict_types=1);

namespace Drupal\meeting_api_bbb_recordings\Event;

use Symfony\Contracts\EventDispatcher\Event;

/**
 * Event thrown when a recording is ready.
 */
final class RecordingReadyEvent extends Event {

  public function __construct(
    public readonly string $meetingId,
    public readonly string $recordId,
  ) {}

}
