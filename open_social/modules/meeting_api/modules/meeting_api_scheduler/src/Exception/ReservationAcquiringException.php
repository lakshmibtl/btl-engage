<?php

declare(strict_types=1);

namespace Drupal\meeting_api_scheduler\Exception;

use Drupal\meeting_api_scheduler\Contract\MeetingApiSchedulerExceptionInterface;

/**
 * Exception when an issue happens during the acquisition of a reservation.
 */
class ReservationAcquiringException extends \RuntimeException implements MeetingApiSchedulerExceptionInterface {}
