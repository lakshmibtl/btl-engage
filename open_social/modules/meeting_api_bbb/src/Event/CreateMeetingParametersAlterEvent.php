<?php

declare(strict_types=1);

namespace Drupal\meeting_api_bbb\Event;

use BigBlueButton\Parameters\CreateMeetingParameters;
use Drupal\meeting_api\MeetingAttendeeInterface;
use Drupal\meeting_api\MeetingInterface;
use Symfony\Contracts\EventDispatcher\Event;

/**
 * Event fired before executing the API call to create a meeting.
 */
final class CreateMeetingParametersAlterEvent extends Event {

  public function __construct(
    private readonly CreateMeetingParameters $createMeetingParameters,
    private readonly MeetingInterface $meeting,
    private readonly MeetingAttendeeInterface $meetingAttendee,
  ) {}

  /**
   * Returns the create meeting parameter object.
   *
   * @return \BigBlueButton\Parameters\CreateMeetingParameters
   *   The create meeting parameter object.
   */
  public function getParameters(): CreateMeetingParameters {
    return $this->createMeetingParameters;
  }

  /**
   * Returns the meeting being joined.
   *
   * @return \Drupal\meeting_api\MeetingInterface
   *   The meeting.
   */
  public function getMeeting(): MeetingInterface {
    return $this->meeting;
  }

  /**
   * Returns the attendee that is about to join the meeting.
   *
   * @return \Drupal\meeting_api\MeetingAttendeeInterface
   *   The meeting attendee.
   */
  public function getMeetingAttendee(): MeetingAttendeeInterface {
    return $this->meetingAttendee;
  }

}
