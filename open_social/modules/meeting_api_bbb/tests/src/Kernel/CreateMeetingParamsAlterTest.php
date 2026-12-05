<?php

declare(strict_types=1);

namespace Drupal\Tests\meeting_api_bbb\Kernel;

use Drupal\Core\Url;
use Drupal\KernelTests\KernelTestBase;
use Drupal\key\Entity\Key;
use Drupal\meeting_api\Entity\Meeting;
use Drupal\meeting_api\Entity\MeetingType;
use Drupal\meeting_api\Entity\Server;
use Drupal\meeting_api\MeetingAttendee;
use Drupal\meeting_api\MeetingAttendeeInterface;
use Drupal\meeting_api\MeetingManagerInterface;
use Drupal\Tests\meeting_api_bbb\Traits\AssertUrlTrait;
use Drupal\Tests\meeting_api_bbb\Traits\MockHttpClientTrait;
use Drupal\Tests\user\Traits\UserCreationTrait;

/**
 * Tests that "create meeting" parameters can be altered.
 *
 * @group meeting_api_bbb_recordings
 */
class CreateMeetingParamsAlterTest extends KernelTestBase {

  use AssertUrlTrait;
  use MockHttpClientTrait;
  use UserCreationTrait;

  /**
   * {@inheritdoc}
   */
  protected static $modules = [
    'datetime_range_timezone',
    'key',
    'meeting_api',
    'meeting_api_bbb',
    'meeting_api_bbb_parameter_alter_test',
    'user',
    'system',
  ];

  /**
   * {@inheritdoc}
   */
  protected function setUp(): void {
    parent::setUp();

    $this->installEntitySchema('meeting_api_server');
    $this->installEntitySchema('meeting_api_meeting_type');
    $this->installEntitySchema('meeting_api_meeting');
    $this->installEntitySchema('user');

    $this->container->get('module_handler')->loadInclude('user', 'install');
    user_install();

    $key = Key::create(['id' => 'bbb_test_key_id']);
    $key->setKeyValue('1234');
    $key->save();

    Server::create([
      'id' => 'bbb',
      'backend' => 'bigbluebutton',
      'label' => 'BBB server',
      'backend_config' => [
        'url' => 'https://bigbluebuttonserver.com',
        'key' => 'bbb_test_key_id',
      ],
    ])->save();

    MeetingType::create([
      'id' => 'online',
      'server_id' => 'bbb',
      'label' => 'Online meeting type',
    ])->save();
  }

  /**
   * Tests the event subscriber that adds the recording ready callback.
   */
  public function testEventSubscriber(): void {
    $user = $this->createUser(values: [
      'name' => 'John Doe',
    ]);

    $meeting = Meeting::create([
      'bundle' => 'online',
      'label' => 'Meeting label',
      'uuid' => 'b4c31db5-56e6-4ccf-8783-261b17a787df',
    ]);

    $front_url = Url::fromRoute('<front>')->setAbsolute()->toString();
    $this->mockHttpClientFactory(
      sprintf(
        'https://bigbluebuttonserver.com/api/create?name=Meeting+label&meetingID=b4c31db5-56e6-4ccf-8783-261b17a787df&record=true&autoStartRecording=false&lockSettingsDisableCam=false&lockSettingsDisablePrivateChat=true&lockSettingsDisablePublicChat=false&logoutURL=%s&checksum=5ab5f80ce134fe3e0bc1cc54f970098f2e798cf221d6d3ad7de7f39187f3edbb',
        $front_url,
      ),
      $this->createTestResponseFromFile('createMeeting'),
    );
    $this->assertSameUrl(
      'https://bigbluebuttonserver.com/api/join?meetingID=b4c31db5-56e6-4ccf-8783-261b17a787df&fullName=John+Doe&role=VIEWER&redirect=true&checksum=1df6c545f29a8ea1467f59d489067be2f28092476472438bcbcb6d47544bf951',
      \Drupal::service(MeetingManagerInterface::class)->joinMeeting(
        $meeting,
        new MeetingAttendee($user, MeetingAttendeeInterface::ATTENDEE_ROLE)
      ),
    );

    // Test that the logout URL can be set.
    // @see \Drupal\meeting_api_bbb_parameter_alter_test\EventSubscriber\CreateMeetingEventSubscriber::createMeetingParametersAlter()
    $default_url = Url::fromUserInput('/test-path')->setAbsolute()->toString();
    \Drupal::state()->set('meeting_api_bbb_parameter_alter_test.logout_url', $default_url);

    $this->mockHttpClientFactory(
      sprintf(
        'https://bigbluebuttonserver.com/api/create?name=Meeting+label&meetingID=b4c31db5-56e6-4ccf-8783-261b17a787df&record=true&autoStartRecording=false&lockSettingsDisableCam=false&lockSettingsDisablePrivateChat=true&lockSettingsDisablePublicChat=false&logoutURL=%s&checksum=0a84e0c0f866fcc3937a916279abd684f4462429a4252176dbca1bc0046bc535',
        $default_url,
      ),
      $this->createTestResponseFromFile('createMeeting'),
    );
    $this->assertSameUrl(
      'https://bigbluebuttonserver.com/api/join?meetingID=b4c31db5-56e6-4ccf-8783-261b17a787df&fullName=John+Doe&role=VIEWER&redirect=true&checksum=1df6c545f29a8ea1467f59d489067be2f28092476472438bcbcb6d47544bf951',
      \Drupal::service(MeetingManagerInterface::class)->joinMeeting(
        $meeting,
        new MeetingAttendee($user, MeetingAttendeeInterface::ATTENDEE_ROLE),
      ),
    );
  }

}
