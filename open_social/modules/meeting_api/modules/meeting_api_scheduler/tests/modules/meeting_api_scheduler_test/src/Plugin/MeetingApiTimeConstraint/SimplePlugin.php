<?php

declare(strict_types=1);

namespace Drupal\meeting_api_scheduler_test\Plugin\MeetingApiTimeConstraint;

use Drupal\Core\Form\FormStateInterface;
use Drupal\Core\Plugin\PluginFormInterface;
use Drupal\Core\StringTranslation\StringTranslationTrait;
use Drupal\Core\StringTranslation\TranslatableMarkup;
use Drupal\meeting_api_scheduler\Attribute\TimeConstraint;
use Drupal\meeting_api_scheduler\ValueObject\MeetingRequest;
use Drupal\meeting_api_scheduler\Contract\TimeConstraintEntityInterface;
use Drupal\meeting_api_scheduler\TimeConstraintPluginBase;
use League\Period\Bounds;
use League\Period\Period;
use League\Period\Sequence;

/**
 * A simple test plugin.
 */
#[TimeConstraint(
  id: 'simple_plugin',
  label: new TranslatableMarkup('Simple plugin'),
  description: new TranslatableMarkup('Simple plugin description.'),
)]
class SimplePlugin extends TimeConstraintPluginBase implements PluginFormInterface {

  use StringTranslationTrait;

  /**
   * {@inheritdoc}
   */
  public function defaultConfiguration(): array {
    return [];
  }

  /**
   * {@inheritdoc}
   */
  public function buildConfigurationForm(array $form, FormStateInterface $form_state): array {
    $entity = $form_state->getFormObject()->getEntity();
    assert($entity instanceof TimeConstraintEntityInterface);
    $configuration = $entity->get('plugin_config');

    $form['mode'] = [
      '#type' => 'radios',
      '#title' => $this->t('Mode'),
      '#options' => [
        'one' => $this->t('One'),
        'two' => $this->t('Two'),
        'three' => $this->t('Three'),
      ],
      '#default_value' => $configuration['mode'] ?? 'one',
    ];

    $form['ignore_me'] = [
      '#type' => 'textfield',
      '#title' => $this->t('Ignore this field'),
      '#description' => $this->t('Ignore this field or validation will fail.'),
      '#default_value' => $configuration['ignore_me'] ?? '',
    ];

    return $form;
  }

  /**
   * {@inheritdoc}
   */
  public function validateConfigurationForm(array &$form, FormStateInterface $form_state) {
    if ($form_state->getValue('ignore_me', '') !== '') {
      $form_state->setError($form['ignore_me'], $this->t('Ignore field should be kept empty.'));
    }
  }

  /**
   * {@inheritdoc}
   */
  public function submitConfigurationForm(array &$form, FormStateInterface $form_state) {
    unset($this->configuration['ignore_me']);
  }

  /**
   * {@inheritDoc}
   */
  public function collect(MeetingRequest $meeting_request): Sequence {
    // This should return values based on the the meeting request, we keep this
    // simple returning fixed values.
    return new Sequence(
      Period::after('2025-08-25 10:00:00', '15 minute', Bounds::IncludeAll),
      Period::after('2025-08-26 10:00:00', '15 minute', Bounds::IncludeAll),
      Period::after('2025-08-27 10:00:00', '15 minute', Bounds::IncludeAll),
      Period::after('2025-08-28 10:00:00', '15 minute', Bounds::IncludeAll),
      Period::after('2025-08-29 10:00:00', '15 minute', Bounds::IncludeAll),
    );
  }

}
