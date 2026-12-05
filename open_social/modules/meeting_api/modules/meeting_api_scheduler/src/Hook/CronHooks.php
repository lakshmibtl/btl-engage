<?php

declare(strict_types=1);

namespace Drupal\meeting_api_scheduler\Hook;

use Drupal\Component\Datetime\TimeInterface;
use Drupal\Core\Database\Connection;
use Drupal\Core\Hook\Attribute\Hook;

/**
 * Contains cron-related hooks.
 */
final class CronHooks {

  public function __construct(
    protected TimeInterface $time,
    protected Connection $connection,
  ) {}

  /**
   * Purges the expired soft reservations.
   *
   * @phpstan-ignore-next-line attribute.notFound
   */
  #[Hook('cron')]
  public function purgeExpiredSoftReservations(): void {
    $this->connection->delete('meeting_api_scheduler_soft_reservations')
      ->condition('expiration', $this->time->getRequestTime(), '<')
      ->execute();
  }

}
