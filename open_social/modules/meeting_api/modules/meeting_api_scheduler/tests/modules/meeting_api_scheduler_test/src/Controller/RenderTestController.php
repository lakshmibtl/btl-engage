<?php

declare(strict_types=1);

namespace Drupal\meeting_api_scheduler_test\Controller;

use Drupal\Core\DependencyInjection\ContainerInjectionInterface;
use Drupal\Core\PageCache\ResponsePolicy\KillSwitch;
use Drupal\meeting_api\MeetingEntityInterface;
use Drupal\meeting_api\ServerInterface;
use Drupal\meeting_api_scheduler\Enum\PeriodScheduleCalendarView;
use Drupal\meeting_api_scheduler\ValueObject\MeetingRequest;
use Symfony\Component\DependencyInjection\ContainerInterface;

/**
 * Controller for testing the period schedule element.
 */
class RenderTestController implements ContainerInjectionInterface {

  public function __construct(
    protected KillSwitch $killSwitch,
  ) {}

  /**
   * {@inheritdoc}
   */
  public static function create(ContainerInterface $container) {
    return new static(
      $container->get(KillSwitch::class),
    );
  }

  /**
   * Renders a period schedule element based on the values passed.
   *
   * @param \Drupal\meeting_api\ServerInterface $server
   *   The server for which to generate the schedule.
   * @param string $calendar_view
   *   The calendar view. Either "day" or "week".
   * @param string $start
   *   The start date in \DateTimeInterface::ATOM format.
   * @param string $end
   *   The end date in \DateTimeInterface::ATOM format.
   * @param string $attendees
   *   The number of attendees.
   *
   * @return array
   *   The render array.
   */
  public function periodSchedule(ServerInterface $server, string $calendar_view, string $start, string $end, string $attendees): array {
    return [
      '#type' => 'meeting_api_period_schedule',
      '#meeting_request' => new MeetingRequest(
        \DateTimeImmutable::createFromFormat(\DateTimeInterface::ATOM, $start),
        \DateTimeImmutable::createFromFormat(\DateTimeInterface::ATOM, $end),
        (int) $attendees,
        $server->id(),
      ),
      '#show_prev_next_controls' => FALSE,
      '#calendar_view' => match ($calendar_view) {
        'day' => PeriodScheduleCalendarView::Day,
        'week' => PeriodScheduleCalendarView::Week,
      },
    ];
  }

  /**
   * Renders a period schedule element with prev/next controls enabled.
   *
   * @param string $calendar_view
   *   The calendar view. Either "day" or "week".
   * @param bool $timezone
   *   Whether the timezone parameter should be UTC or +1h.
   *
   * @return array
   *   The render array.
   */
  public function previousNextControls(string $calendar_view, bool $timezone = FALSE): array {
    $timezone_string = $timezone ? '+01:00' : '+00:00';

    return [
      '#type' => 'meeting_api_period_schedule',
      '#meeting_request' => new MeetingRequest(
        \DateTimeImmutable::createFromFormat(\DateTimeInterface::ATOM, '2025-11-07T09:00:00' . $timezone_string),
        \DateTimeImmutable::createFromFormat(\DateTimeInterface::ATOM, '2025-11-07T10:00:00' . $timezone_string),
        5,
        'foo_server',
      ),
      '#show_prev_next_controls' => TRUE,
      '#calendar_view' => match ($calendar_view) {
        'day' => PeriodScheduleCalendarView::Day,
        'week' => PeriodScheduleCalendarView::Week,
      },
    ];
  }

  /**
   * Renders a period schedule for the foo_server with one meeting excluded.
   *
   * @param \Drupal\meeting_api\MeetingEntityInterface $meeting
   *   The meeting to exclude.
   *
   * @return array
   *   The render array.
   */
  public function periodScheduleExcludeMeeting(MeetingEntityInterface $meeting): array {
    return [
      '#type' => 'meeting_api_period_schedule',
      '#meeting_request' => new MeetingRequest(
        \DateTimeImmutable::createFromFormat(\DateTimeInterface::ATOM, '2025-11-17T09:00:00+00:00'),
        \DateTimeImmutable::createFromFormat(\DateTimeInterface::ATOM, '2025-11-17T10:00:00+00:00'),
        3,
        'foo_server',
        $meeting->id(),
      ),
    ];
  }

  /**
   * Renders multiple period schedule elements.
   *
   * @param bool $different_date
   *   Whether the second period element should query a different date.
   *
   * @return array
   *   The render array.
   */
  public function doubleInstance(bool $different_date = FALSE): array {
    $second_element_day = $different_date ? '08' : '07';
    $second_element_timezone = $different_date ? '+01:00' : '+00:00';

    return [
      [
        '#type' => 'meeting_api_period_schedule',
        '#meeting_request' => new MeetingRequest(
          \DateTimeImmutable::createFromFormat(\DateTimeInterface::ATOM, '2025-11-07T09:00:00+00:00'),
          \DateTimeImmutable::createFromFormat(\DateTimeInterface::ATOM, '2025-11-07T10:00:00+00:00'),
          8,
          'foo_server',
        ),
        '#show_prev_next_controls' => TRUE,
      ],
      [
        '#type' => 'meeting_api_period_schedule',
        '#meeting_request' => new MeetingRequest(
          \DateTimeImmutable::createFromFormat(\DateTimeInterface::ATOM, '2025-11-' . $second_element_day . 'T09:00:00' . $second_element_timezone),
          \DateTimeImmutable::createFromFormat(\DateTimeInterface::ATOM, '2025-11-' . $second_element_day . 'T10:00:00' . $second_element_timezone),
          4,
          'foo_server',
        ),
        '#show_prev_next_controls' => TRUE,
      ],
    ];
  }

  /**
   * Renders a schedule element with draggable slot selection.
   *
   * @return array
   *   The render array.
   */
  public function draggable(): array {
    return [
      '#type' => 'meeting_api_period_schedule',
      '#meeting_request' => new MeetingRequest(
        \DateTimeImmutable::createFromFormat(\DateTimeInterface::ATOM, '2025-11-18T11:00:00+00:00'),
        \DateTimeImmutable::createFromFormat(\DateTimeInterface::ATOM, '2025-11-18T12:00:00+00:00'),
        2,
        'foo_server',
      ),
      '#show_prev_next_controls' => TRUE,
      '#allow_slot_dragging' => TRUE,
    ];
  }

  /**
   * Renders a schedule element with different day column headers format.
   *
   * @param string $calendar_view
   *   The calendar view. Either "day" or "week".
   *
   * @return array
   *   The render array.
   */
  public function dayHeaderFormat(string $calendar_view): array {
    return [
      '#type' => 'meeting_api_period_schedule',
      '#meeting_request' => new MeetingRequest(
        \DateTimeImmutable::createFromFormat(\DateTimeInterface::ATOM, '2026-02-05T14:00:00+01:00'),
        \DateTimeImmutable::createFromFormat(\DateTimeInterface::ATOM, '2026-02-05T18:00:00+01:00'),
        20,
        'foo_server',
      ),
      '#calendar_view' => match ($calendar_view) {
        'day' => PeriodScheduleCalendarView::Day,
        'week' => PeriodScheduleCalendarView::Week,
      },
      '#day_header_format' => [
        'weekday' => 'short',
        'day' => 'numeric',
        'month' => 'numeric',
        'omitCommas' => TRUE,
      ],
    ];
  }

  /**
   * Renders multiple period schedule elements.
   *
   * @return array
   *   The render array.
   */
  public function alterOptions(): array {
    return [
      [
        '#type' => 'meeting_api_period_schedule',
        '#meeting_request' => new MeetingRequest(
          \DateTimeImmutable::createFromFormat(\DateTimeInterface::ATOM, '2026-02-06T09:00:00+00:00'),
          \DateTimeImmutable::createFromFormat(\DateTimeInterface::ATOM, '2026-02-06T10:00:00+00:00'),
          2,
          'foo_server',
        ),
      ],
      [
        '#type' => 'meeting_api_period_schedule',
        '#meeting_request' => new MeetingRequest(
          \DateTimeImmutable::createFromFormat(\DateTimeInterface::ATOM, '2026-02-12T14:00:00+00:00'),
          \DateTimeImmutable::createFromFormat(\DateTimeInterface::ATOM, '2026-02-12T15:00:00+00:00'),
          4,
          'foo_server',
        ),
      ],
      [
        '#type' => 'meeting_api_period_schedule',
        '#meeting_request' => new MeetingRequest(
          \DateTimeImmutable::createFromFormat(\DateTimeInterface::ATOM, '2026-01-15T16:00:00+00:00'),
          \DateTimeImmutable::createFromFormat(\DateTimeInterface::ATOM, '2026-01-15T18:00:00+00:00'),
          3,
          'foo_server',
        ),
      ],
      '#attached' => [
        'library' => ['meeting_api_scheduler_test/period-schedule-test-alter-options'],
      ],
    ];
  }

}
