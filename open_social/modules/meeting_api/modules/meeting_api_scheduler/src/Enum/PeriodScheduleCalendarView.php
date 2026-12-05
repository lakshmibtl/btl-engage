<?php

declare(strict_types=1);

namespace Drupal\meeting_api_scheduler\Enum;

/**
 * Represents possible calendar view modes for the period schedule element.
 */
enum PeriodScheduleCalendarView: string {

  // Day view.
  case Day = 'timeGridDay';

  // Week view.
  case Week = 'timeGridWeek';

}
