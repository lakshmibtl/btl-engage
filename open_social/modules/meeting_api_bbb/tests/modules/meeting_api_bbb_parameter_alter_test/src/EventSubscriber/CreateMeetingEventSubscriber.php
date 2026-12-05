<?php

declare(strict_types=1);

namespace Drupal\meeting_api_bbb_parameter_alter_test\EventSubscriber;

use Drupal\Core\State\StateInterface;
use Drupal\meeting_api_bbb\Event\CreateMeetingParametersAlterEvent;
use Symfony\Component\EventDispatcher\EventSubscriberInterface;

/**
 * Event subscriber for the BBB create meeting event.
 */
final class CreateMeetingEventSubscriber implements EventSubscriberInterface {

  public function __construct(
    protected readonly StateInterface $state,
  ) {
  }

  /**
   * {@inheritdoc}
   */
  public static function getSubscribedEvents() {
    return [
      CreateMeetingParametersAlterEvent::class => ['createMeetingParametersAlter'],
    ];
  }

  /**
   * Sets the URL for the logout URL.
   *
   * @param \Drupal\meeting_api_bbb\Event\CreateMeetingParametersAlterEvent $event
   *   The event.
   */
  public function createMeetingParametersAlter(CreateMeetingParametersAlterEvent $event): void {
    $logout_url = $this->state->get('meeting_api_bbb_parameter_alter_test.logout_url');
    if (!is_string($logout_url)) {
      return;
    }

    $event->getParameters()->setLogoutUrl($logout_url);
  }

}
