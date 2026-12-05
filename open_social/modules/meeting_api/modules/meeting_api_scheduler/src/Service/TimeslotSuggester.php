<?php

declare(strict_types=1);

namespace Drupal\meeting_api_scheduler\Service;

use Drupal\meeting_api_scheduler\Contract\TimeslotSuggesterInterface;
use Drupal\meeting_api_scheduler\ValueObject\MeetingRequest;
use League\Period\Period;
use League\Period\Sequence;

/**
 * Service that suggests time slots based on server availability.
 */
final class TimeslotSuggester implements TimeslotSuggesterInterface {

  public function __construct(
    protected readonly TimeConstraintManager $timeConstraintManager,
  ) {}

  /**
   * {@inheritdoc}
   */
  public function suggestSlot(MeetingRequest $time_window, \DateTimeImmutable $preferred_time_start, \DateTimeImmutable $preferred_time_end): ?Period {
    $period = Period::fromDate($preferred_time_start, $preferred_time_end);
    $time_window_period = Period::fromDate($time_window->startTime, $time_window->endTime);

    if (!$period->isDuring($time_window_period)) {
      throw new \InvalidArgumentException('The preferred time is not fully contained in the specified time window.');
    }

    $busy_slots = $this->timeConstraintManager->collect($time_window);

    // If no slots are busy in the time frame, no further calculation is needed.
    if ($busy_slots->isEmpty()) {
      return $period;
    }

    // If the preferred time slot is free, return it.
    $is_period_busy = $busy_slots->some(static fn (Period $interval): bool => $interval->overlaps($period));
    if (!$is_period_busy) {
      return $period;
    }

    // Calculate all free slots in the time frame specified.
    $free_slots = (new Sequence($time_window_period))
      ->subtract($busy_slots);

    // Split the free slots based on whether they would move the requested
    // period forward or backwards time-wise. Use the amount of seconds the
    // period was moved as key to allow sorting.
    $before = [];
    $after = [];
    foreach ($free_slots as $slot) {
      // Remove slots that cannot fit the requested time slot duration.
      if ($slot->durationLessThan($period)) {
        continue;
      }

      if ($slot->startDate > $period->startDate) {
        // The slot is after, so the closest time is the start of it.
        $after[$slot->startDate->getTimestamp() - $period->startDate->getTimestamp()] = $slot;
      }
      else {
        // The slot is before, so the real time distance should be calculated
        // from the end of the free slot.
        $before[$period->endDate->getTimestamp() - $slot->endDate->getTimestamp()] = $slot;
      }
    }

    // No available free slots that can fit the requested duration.
    if (empty($before) && empty($after)) {
      return NULL;
    }

    // Pick the closest time slot for each direction.
    ksort($before);
    ksort($after);
    // If the slots collide (same distance in seconds), a later timeslot is
    // picked first (plus operator).
    $candidates = array_slice($after, 0, 1, TRUE) + array_slice($before, 0, 1, TRUE);

    // @todo create business hours period, see which of the two fits the most of
    //   the requested meeting timeframe in it.
    // Choose the closest slot possible to the preferred time slot.
    ksort($candidates);
    $free_slot = array_shift($candidates);
    assert($free_slot instanceof Period);

    // If the duration of the selected time slot matches the expected duration,
    // we can return the slot straight away.
    if ($free_slot->durationEquals($period)) {
      return $free_slot;
    }

    // If the selected slot starts after the preferred time slot, return a slot
    // proposition that starts as early as possible.
    if ($free_slot->startDate > $period->startDate) {
      return Period::after($free_slot->startDate, $period->dateInterval());
    }

    // Return a proposition at the very end of the free slot.
    return Period::before($free_slot->endDate, $period->dateInterval());
  }

}
