<?php

declare(strict_types=1);

namespace Drupal\meeting_api_scheduler\Entity;

use Drupal\Component\Plugin\LazyPluginCollection;
use Drupal\Core\Config\Entity\ConfigEntityBase;
use Drupal\Core\Plugin\DefaultSingleLazyPluginCollection;
use Drupal\meeting_api_scheduler\Contract\TimeConstraintEntityInterface;
use Drupal\meeting_api_scheduler\Contract\TimeConstraintPluginInterface;
use Drupal\meeting_api_scheduler\TimeConstraintPluginManager;

/**
 * Defines the meeting api time constraint entity type.
 *
 * @ConfigEntityType(
 *   id = "meeting_api_time_constraint",
 *   label = @Translation("Meeting API Time constraint"),
 *   label_collection = @Translation("Meeting API Time constraints"),
 *   label_singular = @Translation("time constraint"),
 *   label_plural = @Translation("time constraints"),
 *   label_count = @PluralTranslation(
 *     singular = "@count time constraint",
 *     plural = "@count time constraints",
 *   ),
 *   handlers = {
 *     "list_builder" = "Drupal\meeting_api_scheduler\TimeConstraintListBuilder",
 *     "form" = {
 *       "add" = "Drupal\meeting_api_scheduler\Form\TimeConstraintForm",
 *       "edit" = "Drupal\meeting_api_scheduler\Form\TimeConstraintForm",
 *       "delete" = "Drupal\Core\Entity\EntityDeleteForm",
 *     },
 *   },
 *   admin_permission = "administer meeting_api_time_constraint",
 *   config_prefix = "meeting_api_time_constraint",
 *   entity_keys = {
 *     "id" = "id",
 *     "label" = "label",
 *     "uuid" = "uuid",
 *   },
 *   links = {
 *     "collection" = "/admin/config/services/meeting-api-time-constraint",
 *     "add-form" = "/admin/config/services/meeting-api-time-constraint/add",
 *     "edit-form" = "/admin/config/services/meeting-api-time-constraint/{meeting_api_time_constraint}",
 *     "delete-form" = "/admin/config/services/meeting-api-time-constraint/{meeting_api_time_constraint}/delete",
 *   },
 *   config_export = {
 *     "id",
 *     "label",
 *     "description",
 *     "server_id",
 *     "plugin_id",
 *     "plugin_config",
 *     "uuid",
 *   },
 * )
 */
final class TimeConstraint extends ConfigEntityBase implements TimeConstraintEntityInterface {

  /**
   * The plugin collection that holds the plugin for this entity.
   */
  protected LazyPluginCollection $pluginCollection;

  /**
   * The machine name of this constraint.
   */
  protected string $id;

  /**
   * The human-readable name of the constraint.
   */
  protected string $label;

  /**
   * The server ID for this constraint.
   */
  protected string $server_id;

  /**
   * The ID of the plugin.
   */
  protected string $plugin_id;

  /**
   * The configuration of the plugin.
   */
  protected array $plugin_config = [];

  /**
   * A non-mandatory description of the constraint.
   *
   * @var string|null
   */
  protected ?string $description = NULL;

  /**
   * {@inheritdoc}
   */
  public function calculateDependencies() {
    parent::calculateDependencies();

    // @todo Server is mandatory for now, but it might not be in the future.
    $storage = $this->entityTypeManager()->getStorage('meeting_api_server');
    $server = $storage->load($this->server_id);
    $name = $server->getConfigDependencyName();

    $this->addDependency('config', $name);

    return $this;
  }

  /**
   * Retrieves the plugin collection related to time constraint plugin.
   *
   * @return \Drupal\Component\Plugin\LazyPluginCollection
   *   The plugin collection containing the plugin used by this constraint.
   */
  protected function getPluginCollection(): LazyPluginCollection {
    return $this->pluginCollection ??= new DefaultSingleLazyPluginCollection(
      \Drupal::service(TimeConstraintPluginManager::class),
      $this->get('plugin_id'),
      $this->get('plugin_config'),
    );
  }

  /**
   * {@inheritdoc}
   */
  public function getPluginCollections(): array {
    if (!isset($this->plugin_id)) {
      // The object is not fully initialized.
      // This happens when the server create form is submitted with no plugin.
      return [];
    }

    return [
      'plugin_config' => $this->getPluginCollection(),
    ];
  }

  /**
   * {@inheritdoc}
   */
  public function getPlugin(): TimeConstraintPluginInterface {
    $plugin_id = $this->get('plugin_id');

    return $this->getPluginCollection()->get($plugin_id);
  }

}
