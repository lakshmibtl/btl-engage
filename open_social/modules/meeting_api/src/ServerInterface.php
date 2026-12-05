<?php

declare(strict_types=1);

namespace Drupal\meeting_api;

use Drupal\Core\Config\Entity\ConfigEntityInterface;
use Drupal\Core\Entity\EntityWithPluginCollectionInterface;

/**
 * Provides an interface defining a server entity type.
 */
interface ServerInterface extends ConfigEntityInterface, EntityWithPluginCollectionInterface {

}
