<?php

declare(strict_types=1);

namespace Drupal\meeting_api_scheduler\ValueObject;

/**
 * Immutable value object representing a meeting request.
 */
final class MeetingRequest {

  /**
   * Constructor.
   *
   * @todo Should we use entities for parameters? E.g. server entity instead of
   *   ID.
   *
   * @param \DateTimeImmutable $startTime
   *   The start time.
   * @param \DateTimeImmutable $endTime
   *   The end time.
   * @param int $attendeesCount
   *   The expected maximum attendees.
   * @param string $serverId
   *   The server ID where the meeting will be hosted.
   * @param string|int|null $meetingId
   *   The meeting ID related to the request.
   */
  public function __construct(
    public readonly \DateTimeImmutable $startTime,
    public readonly \DateTimeImmutable $endTime,
    public readonly int $attendeesCount,
    public readonly string $serverId,
    public readonly string|int|null $meetingId = NULL,
  ) {}

}
