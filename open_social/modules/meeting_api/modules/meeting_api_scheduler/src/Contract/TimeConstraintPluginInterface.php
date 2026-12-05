<?php

declare(strict_types=1);

namespace Drupal\meeting_api_scheduler\Contract;

use Drupal\Component\Plugin\ConfigurableInterface;
use Drupal\Component\Plugin\DerivativeInspectionInterface;

/**
 * Interface for meeting_api_time_constraint plugins.
 */
interface TimeConstraintPluginInterface extends ConfigurableInterface, DerivativeInspectionInterface, TimeConstraintCollectorInterface {

  /**
   * Returns the translated plugin label.
   */
  public function label(): string;

}
