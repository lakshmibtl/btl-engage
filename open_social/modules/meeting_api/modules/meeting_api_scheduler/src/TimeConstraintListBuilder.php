<?php

declare(strict_types=1);

namespace Drupal\meeting_api_scheduler;

use Drupal\Core\Config\Entity\ConfigEntityListBuilder;
use Drupal\Core\DependencyInjection\AutowireTrait;
use Drupal\Core\DependencyInjection\ContainerInjectionInterface;
use Drupal\Core\Entity\EntityInterface;
use Drupal\Core\Entity\EntityTypeInterface;
use Drupal\Core\Entity\EntityTypeManagerInterface;
use Symfony\Component\DependencyInjection\ContainerInterface;

/**
 * Provides a listing of meeting api time constraints.
 */
final class TimeConstraintListBuilder extends ConfigEntityListBuilder implements ContainerInjectionInterface {

  use AutowireTrait;

  /**
   * The entity type manager service.
   *
   * @var \Drupal\Core\Entity\EntityTypeManagerInterface
   */
  protected EntityTypeManagerInterface $entityTypeManager;

  /**
   * The time constraint plugin manager.
   *
   * @var \Drupal\meeting_api_scheduler\TimeConstraintPluginManager
   */
  protected TimeConstraintPluginManager $timeConstraintPluginManager;

  /**
   * {@inheritdoc}
   */
  public static function createInstance(ContainerInterface $container, EntityTypeInterface $entity_type) {
    $instance = parent::createInstance($container, $entity_type);
    $instance->entityTypeManager = $container->get(EntityTypeManagerInterface::class);
    $instance->timeConstraintPluginManager = $container->get(TimeConstraintPluginManager::class);

    return $instance;
  }

  /**
   * {@inheritdoc}
   */
  public function buildHeader(): array {
    $header['label'] = $this->t('Label');
    $header['id'] = $this->t('Machine name');
    $header['status'] = $this->t('Status');
    $header['server_id'] = $this->t('Server');
    $header['plugin'] = $this->t('Plugin');

    return $header + parent::buildHeader();
  }

  /**
   * {@inheritdoc}
   */
  public function buildRow(EntityInterface $entity): array {
    $server_storage = $this->entityTypeManager->getStorage('meeting_api_server');

    /** @var \Drupal\meeting_api_scheduler\Contract\TimeConstraintEntityInterface $entity */
    $row['label'] = $entity->label();
    $row['id'] = $entity->id();
    $row['status'] = $entity->status() ? $this->t('Enabled') : $this->t('Disabled');
    $row['server_id'] = $server_storage->load($entity->get('server_id'))->label();
    $row['plugin'] = $this->timeConstraintPluginManager->createInstance($entity->get('plugin_id'))->label();

    return $row + parent::buildRow($entity);
  }

}
