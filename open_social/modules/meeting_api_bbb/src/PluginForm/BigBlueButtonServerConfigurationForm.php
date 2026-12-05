<?php

declare(strict_types=1);

namespace Drupal\meeting_api_bbb\PluginForm;

use BigBlueButton\Enum\HashingAlgorithm;
use Drupal\Core\DependencyInjection\AutowireTrait;
use Drupal\Core\DependencyInjection\ContainerInjectionInterface;
use Drupal\Core\DependencyInjection\DependencySerializationTrait;
use Drupal\Core\Form\FormStateInterface;
use Drupal\Core\Messenger\MessengerInterface;
use Drupal\Core\Plugin\PluginFormBase;
use Drupal\Core\StringTranslation\StringTranslationTrait;
use Drupal\Core\StringTranslation\TranslationInterface;
use Drupal\meeting_api\BackendInterface;
use Drupal\meeting_api\Exception\OperationException;
use Drupal\meeting_api_bbb\Plugin\MeetingApiBackend\BigBlueButton;

/**
 * Configuration form for the "configure" operation of bigbluebutton backend.
 */
class BigBlueButtonServerConfigurationForm extends PluginFormBase implements ContainerInjectionInterface {

  use AutowireTrait;
  use DependencySerializationTrait;
  use StringTranslationTrait;

  public function __construct(
    protected MessengerInterface $messenger,
    TranslationInterface $stringTranslation,
  ) {
    $this->stringTranslation = $stringTranslation;
  }

  /**
   * {@inheritdoc}
   */
  public function buildConfigurationForm(array $form, FormStateInterface $form_state): array {
    assert($this->plugin instanceof BackendInterface);
    $configuration = $this->plugin->getConfiguration();

    // @todo Add better descriptions of the expected values.
    $form['url'] = [
      '#type' => 'url',
      '#title' => $this->t('Server URL'),
      '#required' => TRUE,
      '#default_value' => $configuration['url'],
    ];

    $form['key'] = [
      '#type' => 'key_select',
      '#title' => $this->t('Key'),
      '#required' => TRUE,
      '#default_value' => $configuration['key'],
      '#key_filters' => ['type' => 'authentication'],
    ];

    // SHA-1 is excluded because the recording-ready callback uses JWT (HMAC),
    // and the firebase/php-jwt library does not support HS1 (HMAC-SHA1).
    $algorithms = array_diff(HashingAlgorithm::getValues(), [HashingAlgorithm::SHA_1]);
    $form['algorithm'] = [
      '#type' => 'select',
      '#title' => $this->t('Hashing algorithm'),
      '#required' => TRUE,
      '#options' => array_combine($algorithms, $algorithms),
      '#default_value' => $configuration['algorithm'],
    ];

    $form['connection_test'] = [
      '#type' => 'submit',
      '#name' => 'connection_test',
      '#value' => $this->t('Test connection'),
      '#submit' => [[$this, 'testConnection']],
      '#limit_validation_errors' => [['backend_config']],
      '#ajax' => [
        'callback' => [$form_state->getFormObject(), 'updateBackendAjax'],
        'wrapper' => 'meeting-api-backend-config-wrapper',
      ],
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
    $configuration = [];
    $configuration['url'] = $form_state->getValue('url');
    $configuration['key'] = $form_state->getValue('key');
    $configuration['algorithm'] = $form_state->getValue('algorithm');

    assert($this->plugin instanceof BackendInterface);
    $this->plugin->setConfiguration($configuration);
  }

  /**
   * Tests the connection to the BBB server.
   *
   * @param array $form
   *   The form array.
   * @param \Drupal\Core\Form\FormStateInterface $form_state
   *   The full form state.
   */
  public function testConnection(array $form, FormStateInterface $form_state): void {
    assert($this->plugin instanceof BigBlueButton);
    $this->plugin->setConfiguration([
      'url' => $form_state->getValue(['backend_config', 'url']),
      'key' => $form_state->getValue(['backend_config', 'key']),
      'algorithm' => $form_state->getValue(['backend_config', 'algorithm']),
    ]);

    // Form should be rebuilt and never submitted.
    $form_state->setRebuild();

    $failure_message = NULL;
    try {
      $response = $this->plugin->getClient()->getMeetings();
    }
    catch (OperationException $e) {
      // Operation exceptions wrap an additional error, useful to understand
      // what went wrong with the connection in this case.
      $failure_message = $e->getPrevious()?->getMessage() ?? $e->getMessage();
    }
    catch (\Throwable $e) {
      // Catch any other exceptions.
      $failure_message = $e->getMessage();
    }

    if ($failure_message || $response->failed()) {
      $this->messenger->addError($this->t('Connection to the server failed: %error.', [
        '%error' => $failure_message ?: $response->getMessage(),
      ]));
      return;
    }

    $this->messenger->addStatus($this->t('Connection to the server was successful.'));
  }

}
