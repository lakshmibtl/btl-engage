<?php

declare(strict_types=1);

namespace Drupal\meeting_api_scheduler\Contract;

use Drupal\meeting_api\ServerInterface;
use Drupal\meeting_api_scheduler\ValueObject\MeetingRequest;
use Drupal\user\UserInterface;

/**
 * Interface for soft reservation managers.
 */
interface SoftReservationManagerInterface {

  /**
   * Adds a reservation.
   *
   * @param \Drupal\meeting_api_scheduler\ValueObject\MeetingRequest $meeting_request
   *   The meeting request.
   * @param \Drupal\user\UserInterface $user
   *   The author of the reservation.
   * @param string $uuid
   *   The UUID for the reservation to be updated.
   * @param int $ttl
   *   The maximum expected lock duration in seconds.
   *
   * @throws \Drupal\meeting_api_scheduler\Exception\ReservationAcquiringException
   */
  public function reserve(
    MeetingRequest $meeting_request,
    UserInterface $user,
    string $uuid,
    int $ttl,
  ): void;

  /**
   * Deletes a reservation.
   *
   * @param string $uuid
   *   The identifier of the reservation.
   * @param \Drupal\meeting_api\ServerInterface $server
   *   The server where the reservation is.
   * @param \Drupal\user\UserInterface $user
   *   The author of the reservation.
   *
   * @throws \Drupal\meeting_api_scheduler\Exception\ReservationNotFoundException
   */
  public function remove(
    string $uuid,
    ServerInterface $server,
    UserInterface $user,
  ): void;

  /**
   * Gets the reservations in a server for a period of time.
   *
   * @param \Drupal\meeting_api\ServerInterface $server
   *   The server where the reservation is.
   * @param \DateTimeInterface $start_date
   *   The start date of the reservation.
   * @param \DateTimeInterface $end_date
   *   The end date for the reservation.
   *
   * @return array
   *   The reservation entries as an array of key values.
   */
  public function getServerReservations(
    ServerInterface $server,
    \DateTimeInterface $start_date,
    \DateTimeInterface $end_date,
  ): array;

}
