<?php

declare(strict_types=1);

namespace Drupal\meeting_api_scheduler_test;

use Drupal\Core\State\StateInterface;
use Drupal\meeting_api_scheduler\Contract\TimeConstraintCollectorInterface;
use Drupal\meeting_api_scheduler\ValueObject\MeetingRequest;
use League\Period\Period;
use League\Period\Sequence;

/**
 * A time constraint collector that retrieves periods from state.
 */
class StateBasedCollector implements TimeConstraintCollectorInterface {

  public const STATE_KEY = 'meeting_api_scheduler_test.collector';

  public function __construct(
    protected StateInterface $state,
  ) {}

  /**
   * {@inheritDoc}
   */
  public function collect(MeetingRequest $meeting_request): Sequence {
    $sequence = new Sequence();

    $data = $this->state->get(self::STATE_KEY, []);
    if (empty($data) || !isset($data[$meeting_request->serverId])) {
      return $sequence;
    }

    foreach ($data[$meeting_request->serverId] as $notation) {
      $sequence->push(Period::fromBourbaki(\DateTimeInterface::ATOM, $notation));
    }

    return $sequence;
  }

}
