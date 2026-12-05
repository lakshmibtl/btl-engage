<?php

declare(strict_types=1);

namespace Drupal\meeting_api_scheduler;

use Drupal\Core\Cache\CacheBackendInterface;
use Drupal\Core\Extension\ModuleHandlerInterface;
use Drupal\Core\Plugin\DefaultPluginManager;
use Drupal\meeting_api_scheduler\Attribute\TimeConstraint;
use Drupal\meeting_api_scheduler\Contract\TimeConstraintPluginInterface;

/**
 * TimeConstraint plugin manager.
 */
final class TimeConstraintPluginManager extends DefaultPluginManager {

  /**
   * Constructs the object.
   */
  public function __construct(\Traversable $namespaces, CacheBackendInterface $cache_backend, ModuleHandlerInterface $module_handler) {
    parent::__construct('Plugin/MeetingApiTimeConstraint', $namespaces, $module_handler, TimeConstraintPluginInterface::class, TimeConstraint::class);
    $this->alterInfo('meeting_api_time_constraint_info');
    $this->setCacheBackend($cache_backend, 'meeting_api_time_constraint_plugins');
  }

}
