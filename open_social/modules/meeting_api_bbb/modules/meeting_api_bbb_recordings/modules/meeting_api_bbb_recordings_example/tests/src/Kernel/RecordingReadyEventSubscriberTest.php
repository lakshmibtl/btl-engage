<?php

declare(strict_types=1);

namespace Drupal\Tests\meeting_api_bbb_recordings_example\Kernel;

use Drupal\KernelTests\KernelTestBase;
use Drupal\meeting_api\Entity\Meeting;
use Drupal\meeting_api_bbb_recordings\Event\RecordingReadyEvent;

/**
 * Tests the RecordingReadyEventSubscriber.
 *
 * @group meeting_api_bbb_recordings_example
 */
class RecordingReadyEventSubscriberTest extends KernelTestBase {

  /**
   * {@inheritdoc}
   */
  protected static $modules = [
    'datetime_range_timezone',
    'field',
    'key',
    'meeting_api',
    'meeting_api_bbb',
    'meeting_api_bbb_recordings',
    'meeting_api_bbb_recordings_example',
    'user',
  ];

  /**
   * A valid UUID used for test meeting creation.
   */
  private const MEETING_UUID = '081453af-8227-4731-bda6-2a9cc4749c62';

  /**
   * {@inheritdoc}
   */
  protected function setUp(): void {
    parent::setUp();

    $this->installEntitySchema('meeting_api_server');
    $this->installEntitySchema('meeting_api_meeting_type');
    $this->installEntitySchema('meeting_api_meeting');
    $this->installEntitySchema('user');
    $this->installConfig(['meeting_api_bbb_recordings_example']);
  }

  /**
   * Tests that the recording ID is saved on the meeting entity.
   */
  public function testSubscriber(): void {
    $meeting = Meeting::create([
      'bundle' => 'bbb_example',
      'label' => 'Test meeting',
      'uuid' => self::MEETING_UUID,
    ]);
    $meeting->save();
    $this->assertNull($meeting->get('field_recording_id')->value);

    $record_id = $this->randomMachineName();
    $event = new RecordingReadyEvent(self::MEETING_UUID, $record_id);
    $this->container->get('event_dispatcher')->dispatch($event);

    $meeting = Meeting::load($meeting->id());
    $this->assertSame($record_id, $meeting->get('field_recording_id')->value);
  }

}
