<?php

declare(strict_types=1);

namespace Drupal\meeting_api_foobar_test\Plugin\MeetingApiBackend;

use Drupal\Core\StringTranslation\TranslatableMarkup;
use Drupal\meeting_api\Attribute\Backend;
use Drupal\meeting_api_test\Plugin\MeetingApiBackend\TestBackendBase;

/**
 * Backend plugin used for testing.
 */
#[Backend(
  id: 'foobar',
  label: new TranslatableMarkup('Foobar'),
  description: new TranslatableMarkup('Foobar description.'),
)]
final class Foobar extends TestBackendBase {

  /**
   * {@inheritdoc}
   */
  public function defaultConfiguration(): array {
    return [];
  }

}
