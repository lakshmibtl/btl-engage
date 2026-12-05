<?php

declare(strict_types=1);

namespace Drupal\meeting_api_scheduler_test\Plugin\MeetingApiTimeConstraint;

use Drupal\Core\Form\FormStateInterface;
use Drupal\Core\Plugin\PluginFormInterface;
use Drupal\Core\StringTranslation\StringTranslationTrait;
use Drupal\Core\StringTranslation\TranslatableMarkup;
use Drupal\meeting_api_scheduler\Attribute\TimeConstraint;
use Drupal\meeting_api_scheduler\TimeConstraintPluginBase;
use Drupal\meeting_api_scheduler\ValueObject\MeetingRequest;
use League\Period\Bounds;
use League\Period\Period;
use League\Period\Sequence;

/**
 * Another simple test plugin.
 */
#[TimeConstraint(
  id: 'another_simple_plugin',
  label: new TranslatableMarkup('Another simple plugin'),
  description: new TranslatableMarkup('Another simple plugin description.'),
)]
class AnotherSimplePlugin extends TimeConstraintPluginBase implements PluginFormInterface {

  use StringTranslationTrait;

  /**
   * {@inheritdoc}
   */
  public function defaultConfiguration(): array {
    return [
      'url' => '',
    ];
  }

  /**
   * {@inheritdoc}
   */
  public function buildConfigurationForm(array $form, FormStateInterface $form_state): array {
    $form['url'] = [
      '#type' => 'url',
      '#title' => $this->t('URL'),
      '#required' => TRUE,
      '#default_value' => $this->configuration['url'],
    ];

    return $form;
  }

  /**
   * {@inheritdoc}
   */
  public function validateConfigurationForm(array &$form, FormStateInterface $form_state) {
    // No validation needed.
  }

  /**
   * {@inheritdoc}
   */
  public function submitConfigurationForm(array &$form, FormStateInterface $form_state): void {
    $this->configuration['url'] = $form_state->getValue('url');
  }

  /**
   * {@inheritDoc}
   */
  public function collect(MeetingRequest $meeting_request): Sequence {
    // This should return values based on the the meeting request, we keep this
    // simple returning fixed values.
    return new Sequence(
      Period::after('2025-08-27 14:00:00', '1 hour', Bounds::IncludeAll),
    );
  }

}
