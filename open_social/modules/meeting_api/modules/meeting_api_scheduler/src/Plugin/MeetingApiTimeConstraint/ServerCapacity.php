<?php

declare(strict_types=1);

namespace Drupal\meeting_api_scheduler\Plugin\MeetingApiTimeConstraint;

use Drupal\Core\Form\FormStateInterface;
use Drupal\Core\Plugin\ContainerFactoryPluginInterface;
use Drupal\Core\Plugin\PluginFormInterface;
use Drupal\Core\StringTranslation\StringTranslationTrait;
use Drupal\Core\StringTranslation\TranslatableMarkup;
use Drupal\Core\StringTranslation\TranslationInterface;
use Drupal\meeting_api_scheduler\Attribute\TimeConstraint;
use Drupal\meeting_api_scheduler\ValueObject\MeetingRequest;
use Drupal\meeting_api_scheduler\Contract\TimeConstraintEntityInterface;
use Drupal\meeting_api_scheduler\Service\ServerCapacityManager;
use Drupal\meeting_api_scheduler\TimeConstraintPluginBase;
use League\Period\Period;
use League\Period\Sequence;
use Symfony\Component\DependencyInjection\ContainerInterface;

/**
 * Server capacity plugin to limit by concurrent users.
 */
#[TimeConstraint(
  id: 'server_capacity',
  label: new TranslatableMarkup('Server capacity'),
  description: new TranslatableMarkup('Allows to set a limit for maximum concurrent users in meetings for a server.'),
)]
class ServerCapacity extends TimeConstraintPluginBase implements PluginFormInterface, ContainerFactoryPluginInterface {

  use StringTranslationTrait;

  /**
   * {@inheritdoc}
   */
  public function __construct(
    array $configuration,
    $plugin_id,
    $plugin_definition,
    protected ServerCapacityManager $serverCapacityManager,
    TranslationInterface $stringTranslation,
  ) {
    parent::__construct($configuration, $plugin_id, $plugin_definition);
    $this->stringTranslation = $stringTranslation;
  }

  /**
   * {@inheritdoc}
   */
  public static function create(ContainerInterface $container, array $configuration, $plugin_id, $plugin_definition) {
    return new static(
      $configuration,
      $plugin_id,
      $plugin_definition,
      $container->get(ServerCapacityManager::class),
      $container->get(TranslationInterface::class),
    );
  }

  /**
   * {@inheritdoc}
   */
  public function defaultConfiguration(): array {
    return [
      'users_limit' => 0,
    ];
  }

  /**
   * {@inheritdoc}
   */
  public function buildConfigurationForm(array $form, FormStateInterface $form_state): array {
    $entity = $form_state->getFormObject()->getEntity();
    assert($entity instanceof TimeConstraintEntityInterface);
    $configuration = $entity->get('plugin_config');

    $form['users_limit'] = [
      '#type' => 'number',
      '#min' => 0,
      '#title' => $this->t('Concurrent users limit'),
      '#description' => $this->t('<b>Warning:</b> decreasing this value can cause issues for existing meetings.'),
      '#required' => TRUE,
      '#default_value' => $configuration['users_limit'],
    ];

    return $form;
  }

  /**
   * {@inheritdoc}
   */
  public function submitConfigurationForm(array &$form, FormStateInterface $form_state) {
    $this->configuration['users_limit'] = $form_state->getValue('users_limit');
  }

  /**
   * {@inheritdoc}
   */
  public function validateConfigurationForm(array &$form, FormStateInterface $form_state) {
    // The form does not need specific validation.
  }

  /**
   * {@inheritDoc}
   */
  public function collect(MeetingRequest $meeting_request): Sequence {
    $period = Period::fromDate($meeting_request->startTime, $meeting_request->endTime);

    // The user is requesting a meeting that already exceeds the limit.
    if ($meeting_request->attendeesCount > $this->configuration['users_limit']) {
      return new Sequence($period);
    }

    // Gather all elements that use server capacity.
    $slots = $this->serverCapacityManager->getSlots($meeting_request);

    // Sort by: date > weight.
    // This order makes the start dates to have precedence over end dates,
    // joining two possible consecutive blocked periods.
    usort($slots, function ($a, $b) {
      if ($a['date'] != $b['date']) {
        return $a['date'] <=> $b['date'];
      }
      return $a['weight'] <=> $b['weight'];
    });

    $users_load = 0;
    $blocked_intervals = new Sequence();
    $blocked_start = NULL;
    $threshold = $this->configuration['users_limit'] - $meeting_request->attendeesCount;

    // Magic comes here, we iterate over the slots, adding or subtracting the
    // attendees on each. If the total exceeds the limit, we start a blocked
    // time until another event unlocks enough places.
    foreach ($slots as $slot) {
      // We have two cases, meeting has unlimited attendees or not.
      match($slot['attendees']) {
        INF => $users_load += $this->configuration['users_limit'],
        -INF => $users_load -= $this->configuration['users_limit'],
        default => $users_load += $slot['attendees'],
      };

      $is_blocked = $users_load > $threshold;

      // We can only start a new blocked segment if it's not already started.
      if ($blocked_start === NULL) {
        // If the limit overflows we start a new blocked segment.
        if ($is_blocked) {
          $blocked_start = $slot['date'];
        }
        // The block is started so we bail out.
        continue;
      }

      // Segment it's not blocked anymore, add the period and reset the start.
      if (!$is_blocked) {
        $blocked_intervals->push(Period::fromDate($blocked_start, $slot['date']));
        $blocked_start = NULL;
      }
    }

    return $blocked_intervals;
  }

}
