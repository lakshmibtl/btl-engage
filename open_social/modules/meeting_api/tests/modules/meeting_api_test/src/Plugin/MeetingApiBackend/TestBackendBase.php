<?php

declare(strict_types=1);

namespace Drupal\meeting_api_test\Plugin\MeetingApiBackend;

use Drupal\meeting_api\BackendPluginBase;
use Drupal\meeting_api\MeetingAttendeeInterface;
use Drupal\meeting_api\MeetingInterface;

/**
 * Base backend plugin class with methods implementation.
 */
abstract class TestBackendBase extends BackendPluginBase {

  /**
   * {@inheritdoc}
   */
  public function joinMeeting(MeetingInterface $meeting, MeetingAttendeeInterface $user): string {
    return 'https://www.joinmeetingurl.com';
  }

}
