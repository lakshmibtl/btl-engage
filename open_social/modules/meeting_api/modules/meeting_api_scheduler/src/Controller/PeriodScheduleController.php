<?php

declare(strict_types=1);

namespace Drupal\meeting_api_scheduler\Controller;

use Drupal\Component\Utility\Crypt;
use Drupal\Core\DependencyInjection\ContainerInjectionInterface;
use Drupal\Core\KeyValueStore\KeyValueStoreInterface;
use Drupal\Core\Site\Settings;
use Drupal\meeting_api\ServerInterface;
use Drupal\meeting_api_scheduler\Contract\TimeslotSuggesterInterface;
use Drupal\meeting_api_scheduler\Service\TimeConstraintManager;
use Drupal\meeting_api_scheduler\ValueObject\MeetingRequest;
use League\Period\DatePoint;
use League\Period\InvalidInterval;
use League\Period\Period;
use Symfony\Component\DependencyInjection\ContainerInterface;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpKernel\Exception\BadRequestHttpException;

/**
 * Controller that returns events for the period schedule element.
 */
class PeriodScheduleController implements ContainerInjectionInterface {

  public function __construct(
    protected readonly TimeConstraintManager $timeConstraintManager,
    protected readonly KeyValueStoreInterface $keyValueStore,
    protected readonly TimeslotSuggesterInterface $timeslotSuggester,
  ) {}

  /**
   * {@inheritdoc}
   */
  public static function create(ContainerInterface $container) {
    return new static(
      $container->get(TimeConstraintManager::class),
      $container->get('keyvalue')->get('meeting_api_scheduler'),
      $container->get(TimeslotSuggesterInterface::class),
    );
  }

  /**
   * Returns events in a specific timeframe.
   *
   * @param \Symfony\Component\HttpFoundation\Request $request
   *   The request.
   * @param \Drupal\meeting_api\ServerInterface $server
   *   The meeting API server entity.
   * @param string $settings_key
   *   The hashed key of the key/value entry that holds the meeting request
   *   settings.
   *
   * @return \Symfony\Component\HttpFoundation\JsonResponse
   *   A list of reserved time slots.
   */
  public function getEvents(Request $request, ServerInterface $server, string $settings_key) {
    $start_parameter = $request->query->get('start');
    $end_parameter = $request->query->get('end');
    $timezone_parameter = $request->query->get('timeZone');

    if ($start_parameter === NULL || $end_parameter === NULL || $timezone_parameter === NULL) {
      throw new BadRequestHttpException('Parameter "start", "end" and "timeZone" are required.');
    }

    // Prepare the date objects early, so we bail out if any of them is invalid.
    $start_date = $this->createDatePointFromString($start_parameter . $timezone_parameter);
    $end_date = $this->createDatePointFromString($end_parameter . $timezone_parameter);

    // Validate that the time period between start and end does not exceed one
    // week.
    $one_week_period = Period::after($start_date->date, '1 week');
    if ($end_date->date > $one_week_period->endDate) {
      throw new BadRequestHttpException('The time period between start and end dates cannot exceed one week.');
    }

    // The desired start and end parameters are passed only when a suggestion
    // should be returned. They need to be both present or absent.
    $desired_start_parameter = $request->query->get('desiredStart');
    $desired_end_parameter = $request->query->get('desiredEnd');
    if (($desired_start_parameter === NULL) xor ($desired_end_parameter === NULL)) {
      throw new BadRequestHttpException('Parameter "desiredStart" and "desiredEnd" are both required when one of them is present.');
    }
    // At this point either both parameters are NULL or strings. It's enough
    // to check one.
    if ($desired_start_parameter !== NULL) {
      $desired_start_date = $this->createDatePointFromString($desired_start_parameter);
      $desired_end_date = $this->createDatePointFromString($desired_end_parameter);

      // Validate that desired start is before desired end.
      try {
        Period::fromDate($desired_start_date, $desired_end_date);
      }
      catch (InvalidInterval) {
        throw new BadRequestHttpException('Desired end date should be greater or equal to start date.');
      }
    }

    $settings = $this->keyValueStore->get($settings_key, FALSE);
    $settings_key_valid = FALSE;
    if ($settings !== FALSE) {
      $data = serialize($settings) . $server->id();
      $settings_hash = Crypt::hmacBase64($data, Settings::getHashSalt());
      $settings_key_valid = hash_equals($settings_key, $settings_hash);
    }
    if (!$settings_key_valid) {
      throw new BadRequestHttpException('Invalid settings key.');
    }

    $adjusted_meeting_request = new MeetingRequest(
      $start_date->date->setTime(0, 0),
      $end_date->day()->endDate,
      $settings['attendees_count'],
      $server->id(),
      $settings['meeting_id'] ?? NULL,
    );

    $busy_slots = $this->timeConstraintManager->collect($adjusted_meeting_request);

    // Fullcalendar doesn't handle the timezones with the global bundle we use.
    // It falls into "UTC-coercion" mode, ignoring timezones.
    // Therefore, in order to display correctly the whole day, we need to
    // convert all periods to use the timezone from the start date of the
    // meeting request.
    $reference_timezone = $start_date->date->getTimezone();
    $fn_event_formatter = static fn (Period $period): array => [
      'start' => $period->startDate->setTimezone($reference_timezone)->format(\DateTimeInterface::ATOM),
      'end' => $period->endDate->setTimezone($reference_timezone)->format(\DateTimeInterface::ATOM),
    ];
    $array_representation = array_map($fn_event_formatter, $busy_slots->toList());

    // No desired dates were passed, we can return the busy slots.
    if ($desired_start_parameter === NULL) {
      return new JsonResponse($array_representation);
    }

    // Create a function that changes a date's day, keeping the time.
    $fn_change_date = static fn (\DateTimeImmutable $date): \DateTimeImmutable => $date->setDate(
      (int) $start_date->date->format('Y'),
      (int) $start_date->date->format('m'),
      (int) $start_date->date->format('d'),
    );

    // Generate a suggestion for the day, based on the desired timeframe.
    $suggestion = $this->timeslotSuggester->suggestSlot(
      $adjusted_meeting_request,
      $fn_change_date($desired_start_date->date),
      $fn_change_date($desired_end_date->date),
    );

    // If a suggestion was found, return it.
    if ($suggestion instanceof Period) {
      $proposition = $fn_event_formatter($suggestion);
      $proposition['editable'] = TRUE;
      // Temporary color.
      $proposition['backgroundColor'] = '#010101';
      $array_representation[] = $proposition;
    }

    return new JsonResponse($array_representation);
  }

  /**
   * Returns a date object from an ATOM format string.
   *
   * @param string $date_string
   *   A date string representation in ATOM format.
   *
   * @return \League\Period\DatePoint
   *   The date point object.
   *
   * @throws \Symfony\Component\HttpKernel\Exception\BadRequestHttpException
   *   Thrown when the date is invalid.
   */
  protected function createDatePointFromString(string $date_string): DatePoint {
    try {
      $date_point = DatePoint::fromFormat(\DateTimeInterface::ATOM, $date_string);
    }
    catch (InvalidInterval) {
      throw new BadRequestHttpException(sprintf('Invalid date point format: %s should match %s.', $date_string, \DateTimeInterface::ATOM));
    }

    return $date_point;
  }

}
