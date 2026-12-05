<?php

declare(strict_types=1);

namespace Drupal\meeting_api_bbb_recordings_example\EventSubscriber;

use Drupal\Core\Entity\EntityRepositoryInterface;
use Drupal\meeting_api\MeetingEntityInterface;
use Drupal\meeting_api_bbb_recordings\Event\RecordingReadyEvent;
use Symfony\Component\EventDispatcher\EventSubscriberInterface;

/**
 * Persists the recording ID on the meeting entity when a recording is ready.
 */
final class RecordingReadyEventSubscriber implements EventSubscriberInterface {

  public function __construct(
    protected readonly EntityRepositoryInterface $entityRepository,
  ) {}

  /**
   * {@inheritdoc}
   */
  public static function getSubscribedEvents(): array {
    return [
      RecordingReadyEvent::class => ['onRecordingReady'],
    ];
  }

  /**
   * Saves the recording ID on the meeting entity.
   *
   * @param \Drupal\meeting_api_bbb_recordings\Event\RecordingReadyEvent $event
   *   The recording ready event.
   */
  public function onRecordingReady(RecordingReadyEvent $event): void {
    $meeting = $this->entityRepository->loadEntityByUuid('meeting_api_meeting', $event->meetingId);
    if (!$meeting instanceof MeetingEntityInterface || $meeting->bundle() !== 'bbb_example') {
      return;
    }

    $meeting
      ->set('field_recording_id', $event->recordId)
      ->save();
  }

}
