<?php

declare(strict_types=1);

namespace Drupal\meeting_api_scheduler\Exception;

use Drupal\meeting_api_scheduler\Contract\MeetingApiSchedulerExceptionInterface;

/**
 * Exception for a not found reservation.
 */
class ReservationNotFoundException extends \RuntimeException implements MeetingApiSchedulerExceptionInterface {}
