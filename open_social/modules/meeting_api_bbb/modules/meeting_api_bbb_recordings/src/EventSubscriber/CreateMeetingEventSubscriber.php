<?php

declare(strict_types=1);

namespace Drupal\meeting_api_bbb_recordings\EventSubscriber;

use Drupal\Core\Url;
use Drupal\meeting_api_bbb\Event\CreateMeetingParametersAlterEvent;
use Symfony\Component\EventDispatcher\EventSubscriberInterface;

/**
 * Event subscriber for the BBB create meeting event.
 */
class CreateMeetingEventSubscriber implements EventSubscriberInterface {

  /**
   * {@inheritdoc}
   */
  public static function getSubscribedEvents() {
    return [
      CreateMeetingParametersAlterEvent::class => ['createMeetingParametersAlter'],
    ];
  }

  /**
   * Sets the route for the "recording ready" callback.
   *
   * @param \Drupal\meeting_api_bbb\Event\CreateMeetingParametersAlterEvent $event
   *   The event.
   */
  public function createMeetingParametersAlter(CreateMeetingParametersAlterEvent $event): void {
    $create_meeting_params = $event->getParameters();

    // If recordings are disabled, bail out.
    if (!$create_meeting_params->isRecorded()) {
      return;
    }

    // Set the recording callback.
    $create_meeting_params->setRecordingReadyCallbackUrl(
      Url::fromRoute('meeting_api_bbb_recordings.recording_ready', [
        'uuid' => $event->getMeeting()->uuid(),
      ])->setAbsolute()->toString(),
    );
  }

}
