<?php

declare(strict_types=1);

namespace Drupal\Tests\meeting_api_bbb\Traits;

use Drupal\Tests\meeting_api_bbb\Constraint\IsSameUrl;

/**
 * Traits that allows to assert URLs.
 */
trait AssertUrlTrait {

  /**
   * PHPUnit-like assertion method that compares two URLs.
   *
   * @param string $expected
   *   The expected URL.
   * @param string $actual
   *   The actual URL.
   * @param string $message
   *   Failure description message.
   */
  public static function assertSameUrl(string $expected, string $actual, string $message = ''): void {
    self::assertThat($actual, new IsSameUrl($expected), $message);
  }

  /**
   * Creates a constraint to compare two URLs.
   *
   * @param string $expected
   *   The expected value.
   *
   * @return \Drupal\Tests\meeting_api_bbb\Constraint\IsSameUrl
   *   The constraint instance.
   */
  public static function sameUrl(string $expected): IsSameUrl {
    return new IsSameUrl($expected);
  }

}
