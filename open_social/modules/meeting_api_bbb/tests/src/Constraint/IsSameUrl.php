<?php

declare(strict_types=1);

namespace Drupal\Tests\meeting_api_bbb\Constraint;

use Drupal\Component\Utility\UrlHelper;
use PHPUnit\Framework\Constraint\Constraint;
use PHPUnit\Framework\Constraint\IsEqual;
use PHPUnit\Framework\ExpectationFailedException;

/**
 * A PHPUnit constraint to compare URLs.
 *
 * Two URLs are considered the same if their components are the same,
 * regardless of order. E.g. the following are considered the same:
 * - https://example.org/f=1&b=2
 * - https://example.org/b=2&f=1
 */
final class IsSameUrl extends Constraint {

  public function __construct(private readonly string $value) {}

  /**
   * {@inheritdoc}
   */
  public function evaluate(mixed $other, string $description = '', bool $returnResult = FALSE): ?bool {
    // If the string values are already the same, we can prevent further
    // comparisons.
    if ($this->value === $other) {
      return TRUE;
    }

    $expected = UrlHelper::parse($this->value);
    $actual = UrlHelper::parse($other);

    try {
      $result = (new IsEqual($expected))->evaluate($actual, $description, $returnResult);
    }
    catch (ExpectationFailedException $failure) {
      // Replace the message used by the array comparison.
      throw new ExpectationFailedException(
        trim(implode(PHP_EOL, [
          $description,
          'Failed asserting that two URLs are equal.',
        ])),
        $failure->getComparisonFailure(),
      );
    }

    return $result;
  }

  /**
   * {@inheritdoc}
   */
  public function toString(): string {
    return sprintf(
      "is equal to '%s'",
      $this->value,
    );
  }

}
