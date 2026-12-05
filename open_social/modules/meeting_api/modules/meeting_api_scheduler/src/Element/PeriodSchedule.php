<?php

declare(strict_types=1);

namespace Drupal\meeting_api_scheduler\Element;

use Drupal\Component\Utility\Crypt;
use Drupal\Component\Uuid\UuidInterface;
use Drupal\Core\KeyValueStore\KeyValueStoreInterface;
use Drupal\Core\Plugin\ContainerFactoryPluginInterface;
use Drupal\Core\Render\Attribute\RenderElement;
use Drupal\Core\Render\Element\RenderElementBase;
use Drupal\Core\Site\Settings;
use Drupal\Core\Url;
use Drupal\meeting_api_scheduler\Enum\PeriodScheduleCalendarView;
use Drupal\meeting_api_scheduler\Service\TimeConstraintManager;
use Drupal\meeting_api_scheduler\ValueObject\MeetingRequest;
use Symfony\Component\DependencyInjection\ContainerInterface;

/**
 * This element renders a single day schedule, given a meeting request.
 *
 * Properties:
 * - #meeting_request: An instance of
 *   \Drupal\meeting_api_scheduler\ValueObject\MeetingRequest, needed to
 *   fetch the data about the available slots.
 * - #show_prev_next_controls: (optional) Whether the previous and next day
 *   controls should be shown. Defaults to FALSE.
 * - #allow_slot_dragging: Allows to drag the slot to reserve in the calendar.
 * - #calendar_view: The view to use for the calendar. Must be a
 *   \Drupal\meeting_api_scheduler\Enum\PeriodScheduleCalendarView enum case.
 * - #day_header_format: The format of the text that will be displayed on the
 *   calendar’s column headings. Refer to the documentation for the syntax:
 *   https://fullcalendar.io/docs/dayHeaderFormat.
 */
#[RenderElement('meeting_api_period_schedule')]
class PeriodSchedule extends RenderElementBase implements ContainerFactoryPluginInterface {

  /**
   * The key value store.
   *
   * @var \Drupal\Core\KeyValueStore\KeyValueStoreInterface
   */
  protected KeyValueStoreInterface $keyValueStore;

  /**
   * The time constraint manager.
   *
   * @var \Drupal\meeting_api_scheduler\Service\TimeConstraintManager
   */
  protected TimeConstraintManager $timeConstraintManager;

  /**
   * The UUID service.
   *
   * @var \Drupal\Component\Uuid\UuidInterface
   */
  protected UuidInterface $uuid;

  /**
   * {@inheritdoc}
   */
  public static function create(ContainerInterface $container, array $configuration, $plugin_id, $plugin_definition) {
    $instance = new static(
      $configuration,
      $plugin_id,
      $plugin_definition,
    );

    $instance->timeConstraintManager = $container->get(TimeConstraintManager::class);
    $instance->uuid = $container->get(UuidInterface::class);
    $instance->keyValueStore = $container->get('keyvalue')->get('meeting_api_scheduler');

    return $instance;
  }

  /**
   * {@inheritdoc}
   */
  public function getInfo() {
    return [
      '#meeting_request' => NULL,
      '#show_prev_next_controls' => FALSE,
      '#allow_slot_dragging' => FALSE,
      '#calendar_view' => PeriodScheduleCalendarView::Day,
      '#day_header_format' => [
        'weekday' => 'long',
        'day' => 'numeric',
        'month' => 'numeric',
      ],
      '#pre_render' => [
        [$this, 'preRenderElement'],
      ],
    ];
  }

  /**
   * Pre-render callback.
   *
   * @param array $element
   *   The render array being pre-rendered.
   *
   * @return array
   *   The processed render array.
   */
  public function preRenderElement(array $element): array {
    $meeting_request = $element['#meeting_request'];
    if (!$meeting_request instanceof MeetingRequest) {
      return $element;
    }

    $instance_uuid = $this->uuid->generate();

    $settings = [
      'attendees_count' => $meeting_request->attendeesCount,
      'server_id' => $meeting_request->serverId,
      'meeting_id' => $meeting_request->meetingId,
    ];
    $data = serialize($settings) . $meeting_request->serverId;
    $settings_key = Crypt::hmacBase64($data, Settings::getHashSalt());

    if (!$this->keyValueStore->has($settings_key)) {
      $this->keyValueStore->set($settings_key, $settings);
    }

    $element['element'] = [
      '#type' => 'container',
      '#attributes' => [
        'class' => ['period-schedule'],
        'data-instance-uuid' => $instance_uuid,
      ],
      '#attached' => [
        'library' => ['meeting_api_scheduler/period-schedule'],
        'drupalSettings' => [
          'meetingApiScheduler' => [
            $instance_uuid => [
              'timezone' => $meeting_request->startTime->getTimezone()->getName(),
              'initialView' => $element['#calendar_view'] instanceof PeriodScheduleCalendarView ? $element['#calendar_view']->value : PeriodScheduleCalendarView::Day->value,
              'initialDate' => $meeting_request->startTime->format('Y-m-d'),
              // Use the hour specified in the original meeting request as
              // scrolling point of the calendar.
              'scrollTime' => $meeting_request->startTime->format('H:00:00'),
              'showPrevNextControls' => $element['#show_prev_next_controls'],
              'allowSlotDragging' => $element['#allow_slot_dragging'],
              'eventsEndpoint' => Url::fromRoute('meeting_api_scheduler.period_schedule_events', [
                'server' => $meeting_request->serverId,
                'settings_key' => $settings_key,
              ])->setAbsolute()->toString(),
              'desiredStart' => $meeting_request->startTime->format(\DateTimeInterface::ATOM),
              'desiredEnd' => $meeting_request->endTime->format(\DateTimeInterface::ATOM),
              'dayHeaderFormat' => $element['#day_header_format'],
            ],
          ],
        ],
      ],
    ];

    return $element;
  }

}
