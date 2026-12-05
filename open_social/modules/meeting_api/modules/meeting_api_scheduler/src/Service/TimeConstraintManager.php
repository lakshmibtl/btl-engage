<?php

declare(strict_types=1);

namespace Drupal\meeting_api_scheduler\Service;

use Drupal\meeting_api_scheduler\Contract\TimeConstraintCollectorInterface;
use Drupal\meeting_api_scheduler\ValueObject\MeetingRequest;
use League\Period\Period;
use League\Period\Sequence;
use Symfony\Component\DependencyInjection\Attribute\AutowireIterator;

/**
 * Main service to collect time constraint collectors.
 */
final class TimeConstraintManager implements TimeConstraintCollectorInterface {

  public function __construct(
    #[AutowireIterator(TimeConstraintCollectorInterface::class)]
    protected readonly iterable $collectors,
  ) {}

  /**
   * {@inheritDoc}
   */
  public function collect(MeetingRequest $meeting_request): Sequence {
    $intervals = new Sequence();

    foreach ($this->collectors as $collector) {
      $collector_intervals = $collector->collect($meeting_request)->toList();
      $intervals->push(...$collector_intervals);
    }

    $window = Period::fromDate(
      $meeting_request->startTime,
      $meeting_request->endTime,
    );
    $intervals = $intervals
      // Keep periods that overlap the wanted time window.
      ->filter(fn (Period $p) => $p->overlaps($window))
      // Clip periods to fit inside the window.
      ->map(fn (Period $p) => $p->intersect($window));

    return $intervals->unions();
  }

}
