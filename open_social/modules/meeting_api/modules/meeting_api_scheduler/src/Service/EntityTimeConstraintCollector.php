<?php

declare(strict_types=1);

namespace Drupal\meeting_api_scheduler\Service;

use Drupal\Core\Entity\EntityTypeManagerInterface;
use Drupal\meeting_api_scheduler\Contract\TimeConstraintCollectorInterface;
use Drupal\meeting_api_scheduler\ValueObject\MeetingRequest;
use League\Period\Sequence;

/**
 * Collector to gather entity constraints.
 */
final class EntityTimeConstraintCollector implements TimeConstraintCollectorInterface {

  public function __construct(
    protected readonly EntityTypeManagerInterface $entityTypeManager,
  ) {}

  /**
   * {@inheritDoc}
   */
  public function collect(MeetingRequest $meeting_request): Sequence {
    $constraints_storage = $this->entityTypeManager->getStorage('meeting_api_time_constraint');

    // Since constraints are tied to servers, we collect only server related
    // entities.
    $entities = $constraints_storage->loadByProperties(['server_id' => $meeting_request->serverId]);

    $intervals = new Sequence();
    /** @var \Drupal\meeting_api_scheduler\Entity\TimeConstraint $entity */
    foreach ($entities as $entity) {
      $entity_intervals = $entity->getPlugin()->collect($meeting_request)->toList();
      $intervals->push(...$entity_intervals);
    }

    return $intervals;
  }

}
