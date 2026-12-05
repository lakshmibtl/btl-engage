<?php

declare(strict_types=1);

namespace Drupal\meeting_api_scheduler_test\Hook;

use Drupal\Core\Hook\Attribute\Hook;

/**
 * Contains page hook implementations.
 */
final class PageHooks {

  /**
   * Implements hook_page_attachments().
   *
   * @phpstan-ignore-next-line attribute.notFound
   */
  #[Hook('page_attachments')]
  public function pageAttachments(array &$attachments): void {
    $attachments['#attached']['library'][] = 'meeting_api_scheduler_test/period-schedule-test';
  }

}
