<?php

namespace Drupal\Tests\crop;

use Drupal\crop\CropInterface;

/**
 * Crop test trait.
 */
trait CropTestTrait {

  /**
   * Get crop hash.
   *
   * @param \Drupal\crop\CropInterface $crop
   *   Crop effect.
   *
   * @return string
   *   Hash used in url
   *
   * @see crop_file_url_alter()
   */
  protected function getShortenedHash(CropInterface $crop): string {
    return substr(md5(implode($crop->position()) . implode($crop->anchor())), 0, 8);
  }

}
