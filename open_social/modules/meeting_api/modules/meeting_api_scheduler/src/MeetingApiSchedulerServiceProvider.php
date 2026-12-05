<?php

declare(strict_types=1);

namespace Drupal\meeting_api_scheduler;

use Drupal\Core\DependencyInjection\ContainerBuilder;
use Drupal\Core\DependencyInjection\ServiceProviderInterface;
use Drupal\meeting_api_scheduler\Contract\SlotsCollectorInterface;

/**
 * Service provider for meeting api scheduler services.
 */
class MeetingApiSchedulerServiceProvider implements ServiceProviderInterface {

  /**
   * {@inheritdoc}
   */
  public function register(ContainerBuilder $container) {
    $container->registerForAutoconfiguration(SlotsCollectorInterface::class)
      ->addTag(SlotsCollectorInterface::class);
  }

}
