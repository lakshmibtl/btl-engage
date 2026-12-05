<?php

declare(strict_types=1);

namespace Drupal\meeting_api_scheduler_test\Plugin\MeetingApiTimeConstraint;

use Drupal\Core\StringTranslation\TranslatableMarkup;
use Drupal\meeting_api_scheduler\Attribute\TimeConstraint;
use Drupal\meeting_api_scheduler\ValueObject\MeetingRequest;
use Drupal\meeting_api_scheduler\TimeConstraintPluginBase;
use League\Period\Bounds;
use League\Period\Period;
use League\Period\Sequence;

/**
 * A simple plugin with no forms provided.
 */
#[TimeConstraint(
  id: 'simple_no_forms',
  label: new TranslatableMarkup('Simple plugin without forms'),
  description: new TranslatableMarkup('Plugin that has no configuration form.'),
)]
class SimplePluginWithoutForms extends TimeConstraintPluginBase {

  /**
   * {@inheritdoc}
   */
  public function defaultConfiguration() {
    return [];
  }

  /**
   * {@inheritDoc}
   */
  public function collect(MeetingRequest $meeting_request): Sequence {
    // This should return values based on the the meeting request, we keep this
    // simple returning fixed values.
    return new Sequence(
      Period::after('2025-08-25 10:00:00', '30 minute', Bounds::IncludeAll),
      Period::after('2025-08-25 10:00:00', '30 minute', Bounds::IncludeAll),
      Period::after('2025-08-25 10:30:00', '30 minute', Bounds::IncludeAll),
    );
  }

}
