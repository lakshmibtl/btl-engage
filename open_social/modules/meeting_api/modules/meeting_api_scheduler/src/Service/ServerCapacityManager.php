<?php

declare(strict_types=1);

namespace Drupal\meeting_api_scheduler\Service;

use Drupal\meeting_api_scheduler\Contract\SlotsCollectorInterface;
use Drupal\meeting_api_scheduler\ValueObject\MeetingRequest;
use Symfony\Component\DependencyInjection\Attribute\AutowireIterator;

/**
 * Server capacity manager.
 */
final class ServerCapacityManager implements SlotsCollectorInterface {

  public function __construct(
    #[AutowireIterator(SlotsCollectorInterface::class)]
    protected readonly iterable $collectors,
  ) {}

  /**
   * {@inheritDoc}
   */
  public function getSlots(MeetingRequest $meeting_request): array {
    $slots = [];

    foreach ($this->collectors as $collector) {
      $slots = array_merge($slots, $collector->getSlots($meeting_request));
    }

    return $slots;
  }

}
