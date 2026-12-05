<?php

declare(strict_types=1);

namespace Drupal\meeting_api_scheduler\Contract;

use Drupal\Core\Config\Entity\ConfigEntityInterface;
use Drupal\Core\Entity\EntityWithPluginCollectionInterface;

/**
 * Provides an interface defining a meeting api time constraint entity type.
 */
interface TimeConstraintEntityInterface extends ConfigEntityInterface, EntityWithPluginCollectionInterface {

  /**
   * Retrieves the plugin related to the entity.
   *
   * @return TimeConstraintPluginInterface
   *   The time constraint plugin.
   */
  public function getPlugin(): TimeConstraintPluginInterface;

}
