<?php

declare(strict_types=1);

namespace Drupal\Tests\meeting_api_scheduler\Traits;

/**
 * Trait with helpers to verify soft reservations table.
 */
trait SoftReservationsTableTrait {

  /**
   * Adds entries in the table.
   *
   * @param array $values
   *   The associative array with fields values to insert in the table.
   */
  protected function addReservation($values): void {
    \Drupal::database()->insert('meeting_api_scheduler_soft_reservations')
      ->fields($values)
      ->execute();
  }

  /**
   * Retrieves all the reservations in the table.
   *
   * @return array
   *   The reservations.
   */
  protected function getAllReservations(): array {
    return \Drupal::database()->select('meeting_api_scheduler_soft_reservations', 'l')
      ->fields('l')
      ->orderBy('expiration', 'DESC')
      ->execute()
      ->fetchAll(\PDO::FETCH_ASSOC);
  }

}
