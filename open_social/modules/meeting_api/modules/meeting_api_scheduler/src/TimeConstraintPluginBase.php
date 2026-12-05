<?php

declare(strict_types=1);

namespace Drupal\meeting_api_scheduler;

use Drupal\Component\Plugin\PluginBase;
use Drupal\meeting_api_scheduler\Contract\TimeConstraintPluginInterface;

/**
 * Base class for meeting_api_time_constraint plugins.
 */
abstract class TimeConstraintPluginBase extends PluginBase implements TimeConstraintPluginInterface {

  /**
   * {@inheritdoc}
   */
  public function __construct(array $configuration, $plugin_id, array $plugin_definition) {
    parent::__construct($configuration, $plugin_id, $plugin_definition);

    $this->setConfiguration($configuration);
  }

  /**
   * {@inheritdoc}
   */
  public function label(): string {
    // Cast the label to a string since it is a TranslatableMarkup object.
    return (string) $this->pluginDefinition['label'];
  }

  /**
   * {@inheritdoc}
   */
  public function setConfiguration(array $configuration): void {
    $this->configuration = $configuration + $this->defaultConfiguration();
  }

  /**
   * {@inheritdoc}
   */
  public function getConfiguration(): array {
    return $this->configuration;
  }

}
