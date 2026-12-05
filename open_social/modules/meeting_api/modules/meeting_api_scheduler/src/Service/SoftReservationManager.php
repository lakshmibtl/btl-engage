<?php

declare(strict_types=1);

namespace Drupal\meeting_api_scheduler\Service;

use Drupal\Component\Datetime\TimeInterface;
use Drupal\Core\Database\Connection;
use Drupal\meeting_api\ServerInterface;
use Drupal\meeting_api_scheduler\Contract\SoftReservationManagerInterface;
use Drupal\meeting_api_scheduler\Exception\ReservationAcquiringException;
use Drupal\meeting_api_scheduler\Exception\ReservationNotFoundException;
use Drupal\meeting_api_scheduler\ValueObject\MeetingRequest;
use Drupal\user\UserInterface;

/**
 * The soft reservation manager.
 */
final class SoftReservationManager implements SoftReservationManagerInterface {

  public function __construct(
    private readonly Connection $connection,
    private readonly TimeInterface $time,
  ) {}

  /**
   * {@inheritdoc}
   */
  public function reserve(
    MeetingRequest $meeting_request,
    UserInterface $user,
    string $uuid,
    int $ttl,
  ): void {
    if ($ttl < 0) {
      throw new ReservationAcquiringException('Negative numbers for TTL are not allowed.');
    }

    $time = $this->time->getRequestTime() + $ttl;
    $this->connection->merge('meeting_api_scheduler_soft_reservations')
      ->keys([
        'uuid' => $uuid,
        'server_id' => $meeting_request->serverId,
        'user_id' => (int) $user->id(),
      ])
      ->fields([
        'start_date' => $meeting_request->startTime->getTimestamp(),
        'end_date' => $meeting_request->endTime->getTimestamp(),
        'attendees_number' => $meeting_request->attendeesCount,
        'expiration' => $time,
      ])
      ->execute();
  }

  /**
   * {@inheritdoc}
   */
  public function remove(
    string $uuid,
    ServerInterface $server,
    UserInterface $user,
  ): void {
    if (!$this->reservationExists($uuid, $server, $user)) {
      throw new ReservationNotFoundException('Reservation not found.');
    }

    $this->connection->delete('meeting_api_scheduler_soft_reservations')
      ->condition('uuid', $uuid)
      ->condition('server_id', $server->id())
      ->condition('user_id', $user->id())
      ->execute();
  }

  /**
   * {@inheritdoc}
   */
  public function getServerReservations(
    ServerInterface $server,
    \DateTimeInterface $start_date,
    \DateTimeInterface $end_date,
  ): array {
    return $this->connection->select('meeting_api_scheduler_soft_reservations', 'l')
      ->fields('l')
      ->condition('l.server_id', $server->id())
      ->condition('l.start_date', $end_date->getTimestamp(), '<=')
      ->condition('l.end_date', $start_date->getTimestamp(), '>=')
      ->condition('l.expiration', $this->time->getRequestTime(), '>')
      ->execute()
      ->fetchAll(\PDO::FETCH_ASSOC);
  }

  /**
   * Checks if a reservation exists.
   *
   * @param string $uuid
   *   The identifier of the reservation.
   * @param \Drupal\meeting_api\ServerInterface $server
   *   The server where the reservation is.
   * @param \Drupal\user\UserInterface $user
   *   The author of the reservation.
   *
   * @return bool
   *   If the reservation exists.
   */
  private function reservationExists(
    string $uuid,
    ServerInterface $server,
    UserInterface $user,
  ): bool {
    $query = $this->connection->select('meeting_api_scheduler_soft_reservations', 'l')
      ->fields('l', ['uuid'])
      ->condition('l.uuid', $uuid)
      ->condition('l.server_id', $server->id())
      ->condition('l.user_id', $user->id())
      ->range(0, 1)
      ->execute();

    return $query->fetchField() !== FALSE;
  }

}
