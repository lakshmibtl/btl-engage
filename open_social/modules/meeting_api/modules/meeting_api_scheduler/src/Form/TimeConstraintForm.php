<?php

declare(strict_types=1);

namespace Drupal\meeting_api_scheduler\Form;

use Drupal\Component\Utility\Xss;
use Drupal\Core\DependencyInjection\AutowireTrait;
use Drupal\Core\Entity\EntityForm;
use Drupal\Core\Entity\EntityInterface;
use Drupal\Core\Form\FormStateInterface;
use Drupal\Core\Form\SubformState;
use Drupal\Core\Messenger\MessengerInterface;
use Drupal\Core\Plugin\PluginFormInterface;
use Drupal\Core\Url;
use Drupal\meeting_api\ServerInterface;
use Drupal\meeting_api_scheduler\Entity\TimeConstraint;
use Drupal\meeting_api_scheduler\TimeConstraintPluginManager;

/**
 * Meeting API Time constraint form.
 */
final class TimeConstraintForm extends EntityForm {

  use AutowireTrait;

  public function __construct(
    protected TimeConstraintPluginManager $timeConstraintPluginManager,
    MessengerInterface $messenger,
  ) {
    $this->setMessenger($messenger);
  }

  /**
   * {@inheritdoc}
   */
  public function form(array $form, FormStateInterface $form_state): array {
    $form = parent::form($form, $form_state);

    $servers = $this->entityTypeManager->getStorage('meeting_api_server')->loadMultiple();
    if (empty($servers)) {
      $form['no_servers_warning'] = [
        '#markup' => Xss::filter($this->t('There are no meeting servers available. Please <a href=":create_url">create one</a>.', [
          // This form is shown to privileged users. The route will check for
          // access for the user visiting, so we don't need to check it now.
          ':create_url' => Url::fromRoute('entity.meeting_api_server.add_form')->toString(),
        ])),
      ];

      return $form;
    }

    $plugins = $this->timeConstraintPluginManager->getDefinitions();
    $plugin_options = [];
    foreach ($plugins as $plugin_id => $definition) {
      $plugin = $this->timeConstraintPluginManager->createInstance($plugin_id);
      $plugin_options[$plugin_id] = $plugin->label();
    }

    $form['label'] = [
      '#type' => 'textfield',
      '#title' => $this->t('Label'),
      '#maxlength' => 255,
      '#default_value' => $this->entity->label(),
      '#required' => TRUE,
    ];

    $form['id'] = [
      '#type' => 'machine_name',
      '#default_value' => $this->entity->id(),
      '#machine_name' => [
        'exists' => [TimeConstraint::class, 'load'],
      ],
      '#disabled' => !$this->entity->isNew(),
    ];

    $form['description'] = [
      '#type' => 'textarea',
      '#title' => $this->t('Description'),
      '#default_value' => $this->entity->get('description'),
    ];

    $form['server_id'] = [
      '#type' => 'select',
      '#title' => $this->t('Server'),
      '#description' => $this->t('The server where this time constraint applies.'),
      '#required' => TRUE,
      '#options' => array_map(static fn(ServerInterface $entity) => $entity->label(), $servers),
      '#default_value' => $this->entity->get('server_id'),
    ];

    // Common settings for the select and related submit button.
    $ajax_settings = [
      'callback' => [$this, 'updatePluginAjax'],
      'wrapper' => 'meeting-api-plugin-config-wrapper',
    ];

    $plugin_id = $form_state->get('plugin_id') ?: $this->entity->get('plugin_id');
    $form['plugin_id'] = [
      '#type' => 'select',
      '#title' => $this->t('Plugin'),
      '#description' => $this->t('The time constraint plugin.'),
      '#required' => TRUE,
      '#options' => $plugin_options,
      '#default_value' => $plugin_id,
      '#ajax' => $ajax_settings + [
        'trigger_as' => ['name' => 'plugin_change'],
      ],
    ];
    $form['plugin_change'] = [
      '#type' => 'submit',
      '#value' => $this->t('Change plugin'),
      '#name' => 'plugin_change',
      '#submit' => [[$this, 'updatePlugin']],
      '#ajax' => $ajax_settings,
      '#limit_validation_errors' => [['plugin_id']],
      '#attributes' => ['class' => ['js-hide']],
    ];

    $form['plugin_config'] = [
      '#type' => 'container',
      '#tree' => TRUE,
      '#attributes' => ['id' => 'meeting-api-plugin-config-wrapper'],
    ];

    if (!empty($plugin_id)) {
      // Make sure to store the plugin in state, if a value is provided.
      // This is mostly useful on first form loads.
      $form_state->set('plugin_id', $plugin_id);

      // Instantiate the plugin using the submitted form values, or fall back
      // to the entity values.
      $plugin = $this->timeConstraintPluginManager->createInstance(
        $plugin_id,
        $form_state->getValue('plugin_config', $this->entity->get('plugin_config') ?? [])
      );
      // Attach the plugin configuration form.
      if ($plugin instanceof PluginFormInterface) {
        $form_state->set('plugin_id', $plugin_id);

        $plugin_form_state = SubformState::createForSubform($form['plugin_config'], $form, $form_state);
        $form['plugin_config'] = $plugin->buildConfigurationForm($form['plugin_config'], $plugin_form_state);
        $form['plugin_config']['#type'] = 'details';
        $form['plugin_config']['#title'] = $this->t('Configure %plugin plugin', ['%plugin' => $plugin->label()]);
        $form['plugin_config']['#open'] = TRUE;
      }
    }

    $form['status'] = [
      '#type' => 'checkbox',
      '#title' => $this->t('Enabled'),
      '#default_value' => $this->entity->status(),
    ];

    return $form;
  }

  /**
   * Callback to switch the plugin configuration.
   *
   * @param array $form
   *   The build form.
   * @param \Drupal\Core\Form\FormStateInterface $form_state
   *   The form state.
   */
  public function updatePlugin(array $form, FormStateInterface $form_state): void {
    $submitted_plugin_id = $form_state->getValue('plugin_id');
    $current_plugin_id = $form_state->get('plugin_id');

    if ($submitted_plugin_id !== $current_plugin_id) {
      $form_state->set('plugin_id', $submitted_plugin_id);
      $form_state->setValue('plugin_config', []);
      // Set the empty value for the plugin configuration if changed.
      // Reset the configuration as if the user would have done.
      $user_input = $form_state->getUserInput();
      unset($user_input['plugin_config']);
      $form_state->setUserInput($user_input);
    }

    $form_state->setRebuild();
  }

  /**
   * Ajax callback to update the plugin configuration form element.
   *
   * @param array $form
   *   The build form.
   * @param \Drupal\Core\Form\FormStateInterface $form_state
   *   The form state.
   *
   * @return array
   *   The plugin configuration form element.
   */
  public function updatePluginAjax(array $form, FormStateInterface $form_state): array {
    return $form['plugin_config'];
  }

  /**
   * {@inheritdoc}
   */
  public function validateForm(array &$form, FormStateInterface $form_state): void {
    parent::validateForm($form, $form_state);

    // If the "Change plugin" button has been pressed, we don't need to run
    // validations.
    if ($form_state->getTriggeringElement()['#name'] === 'plugin_change') {
      return;
    }

    // When no plugin is selected, the default form validation will trigger.
    $submitted_plugin_id = $form_state->getValue('plugin_id');
    if ($submitted_plugin_id === NULL) {
      return;
    }

    // If the submitted value differs from the one stored in the state, it
    // means that the submit callback of the change button was not executed.
    // This should happen only when the form is being used without JS.
    $current_plugin_id = $form_state->get('plugin_id');
    if ($submitted_plugin_id !== $current_plugin_id) {
      $form_state->setErrorByName('plugin_id', $this->t('You must configure the selected plugin. Please press the "@button" button.', [
        '@button' => $this->t('Change plugin'),
      ]));
      return;
    }

    // Validate configuration otherwise.
    $plugin = $this->timeConstraintPluginManager->createInstance($current_plugin_id, $form_state->getValue('plugin_config', []));
    if ($plugin instanceof PluginFormInterface) {
      $plugin_form_state = SubformState::createForSubform($form['plugin_config'], $form, $form_state);
      $plugin->validateConfigurationForm($form['plugin_config'], $plugin_form_state);
    }

  }

  /**
   * {@inheritdoc}
   */
  public function submitForm(array &$form, FormStateInterface $form_state): EntityInterface {
    parent::submitForm($form, $form_state);

    $plugin = $this->timeConstraintPluginManager->createInstance($form_state->get('plugin_id'), $form_state->getValue('plugin_config', []));
    if ($plugin instanceof PluginFormInterface) {
      $plugin_form_state = SubformState::createForSubform($form['plugin_config'], $form, $form_state);
      $plugin->submitConfigurationForm($form['plugin_config'], $plugin_form_state);

    }

    $this->entity->set('plugin_config', $plugin->getConfiguration());

    return $this->entity;
  }

  /**
   * {@inheritdoc}
   */
  protected function actions(array $form, FormStateInterface $form_state) {
    $actions = parent::actions($form, $form_state);

    if (isset($form['no_servers_warning']) || isset($form['no_plugins_warning'])) {
      // Hide the save button, but keep the delete button.
      $actions['submit']['#access'] = FALSE;
    }

    return $actions;
  }

  /**
   * {@inheritdoc}
   */
  protected function copyFormValuesToEntity(EntityInterface $entity, array $form, FormStateInterface $form_state) {
    // Avoid copying an empty server to the entity during validation.
    if ($form_state->getValue('server_id', '') === '') {
      $form_state->unsetValue('server_id');
    }
    if ($form_state->getValue('plugin_id', '') === '') {
      $form_state->unsetValue('plugin_id');
    }

    parent::copyFormValuesToEntity($entity, $form, $form_state);
  }

  /**
   * {@inheritdoc}
   */
  public function save(array $form, FormStateInterface $form_state): int {
    $result = parent::save($form, $form_state);
    $message_args = ['%label' => $this->entity->label()];
    $this->messenger()->addStatus(
      match($result) {
        \SAVED_NEW => $this->t('Created new time constraint %label.', $message_args),
        \SAVED_UPDATED => $this->t('Updated time constraint %label.', $message_args),
      }
    );
    $form_state->setRedirectUrl($this->entity->toUrl('collection'));
    return $result;
  }

}
