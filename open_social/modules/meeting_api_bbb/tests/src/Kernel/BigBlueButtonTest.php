<?php

declare(strict_types=1);

namespace Drupal\Tests\meeting_api_bbb\Kernel;

use BigBlueButton\Enum\HashingAlgorithm;
use Drupal\Core\Url;
use Drupal\KernelTests\KernelTestBase;
use Drupal\key\Entity\Key;
use Drupal\key\KeyInterface;
use Drupal\meeting_api\Entity\Meeting;
use Drupal\meeting_api\Entity\MeetingType;
use Drupal\meeting_api\Entity\Server;
use Drupal\meeting_api\MeetingAttendeeInterface;
use Drupal\meeting_api\MeetingEntityInterface;
use Drupal\meeting_api\MeetingManagerInterface;
use Drupal\meeting_api\MeetingAttendee;
use Drupal\meeting_api\ServerInterface;
use Drupal\Tests\meeting_api_bbb\Traits\AssertUrlTrait;
use Drupal\Tests\meeting_api_bbb\Traits\MockHttpClientTrait;
use Drupal\Tests\user\Traits\UserCreationTrait;

/**
 * Tests join meeting operation.
 *
 * @group meeting_api_bbb
 */
class BigBlueButtonTest extends KernelTestBase {

  use AssertUrlTrait;
  use MockHttpClientTrait;
  use UserCreationTrait;

  /**
   * {@inheritdoc}
   */
  protected static $modules = [
    'meeting_api',
    'meeting_api_bbb',
    'key',
    'user',
    'datetime_range_timezone',
    'system',
  ];

  /**
   * Key used on API requests.
   */
  protected KeyInterface $key;

  /**
   * Server entity where operations are performed.
   */
  protected ServerInterface $server;

  /**
   * Meeting type entity used for the meeting.
   */
  protected MeetingType $meetingType;

  /**
   * Meeting used for the operations.
   */
  protected MeetingEntityInterface $meeting;

  /**
   * {@inheritdoc}
   */
  protected function setUp(): void {
    parent::setUp();

    $this->installEntitySchema('meeting_api_server');
    $this->installEntitySchema('meeting_api_meeting_type');
    $this->installEntitySchema('meeting_api_meeting');
    $this->installEntitySchema('user');

    $key = Key::create(['id' => 'bbb_test_key_id']);
    $key->setKeyValue('1234');
    $key->save();

    $this->server = Server::create([
      'id' => 'server',
      'backend' => 'bigbluebutton',
      'label' => 'Server',
      'backend_config' => [
        'url' => 'https://bigbluebuttonserver.com',
        'key' => 'bbb_test_key_id',
        'algorithm' => HashingAlgorithm::SHA_256,
      ],
    ]);
    $this->server->save();

    $this->meetingType = MeetingType::create([
      'id' => 'meeting_type',
      'server_id' => 'server',
      'label' => 'Meeting type',
    ]);
    $this->meetingType->save();

    $this->meeting = Meeting::create([
      'bundle' => 'meeting_type',
      'label' => 'Fancy meeting',
      // Use a fixed uuid to have a stable checksum.
      'uuid' => '4321',
    ]);
    $this->meeting->save();
  }

  /**
   * Tests successful join meeting operation.
   */
  public function testJoinMeeting(): void {
    $user_bob = $this->createUser(name: 'Bob');
    $front_url = Url::fromRoute('<front>')->setAbsolute()->toString();

    $this->mockHttpClientFactory(
      sprintf(
        'https://bigbluebuttonserver.com/api/create?name=Fancy+meeting&meetingID=4321&record=true&autoStartRecording=false&lockSettingsDisableCam=false&lockSettingsDisablePrivateChat=true&lockSettingsDisablePublicChat=false&logoutURL=%s&checksum=85498435bf765862a0050c5308b67255eb18fc98b0208e603c1d7bdec0790c47',
        $front_url,
      ),
      $this->createTestResponseFromFile('createMeeting'),
    );

    // Join a meeting with minimum parameters.
    $this->assertSameUrl(
      'https://bigbluebuttonserver.com/api/join?' .
        implode('&', [
          'meetingID=4321',
          'fullName=Bob',
          'role=VIEWER',
          'redirect=true',
          'checksum=330e84e2362846578a8d3247349bb785805481dfc8ab4c102261cc834c0c0652',
        ]),
      // Since the container has been rebuilt in ::mockHttpClientFactory(), we
      // need to always fetch a new instance of the meeting manager so that
      // all dependencies are up to date.
      \Drupal::service(MeetingManagerInterface::class)->joinMeeting(
        $this->meeting,
        new MeetingAttendee($user_bob, MeetingAttendeeInterface::ATTENDEE_ROLE)
      ),
    );

    // Set a different role for the user.
    $this->mockHttpClientFactory(
      sprintf(
        'https://bigbluebuttonserver.com/api/create?name=Fancy+meeting&meetingID=4321&record=true&autoStartRecording=false&lockSettingsDisableCam=false&lockSettingsDisablePrivateChat=true&lockSettingsDisablePublicChat=false&logoutURL=%s&checksum=85498435bf765862a0050c5308b67255eb18fc98b0208e603c1d7bdec0790c47',
        $front_url,
      ),
      $this->createTestResponseFromFile('createMeeting'),
    );
    $this->assertSameUrl(
      'https://bigbluebuttonserver.com/api/join?' .
        implode('&', [
          'meetingID=4321',
          'fullName=Jay',
          'role=MODERATOR',
          'redirect=true',
          'checksum=adca11e4d6fb2ef0acd0bd79791286c15d614af852b3ed7946a9d9239e1a0da4',
        ]),
      \Drupal::service(MeetingManagerInterface::class)->joinMeeting(
        $this->meeting,
        new MeetingAttendee($this->createUser(name: 'Jay'), MeetingAttendeeInterface::MODERATOR_ROLE)
      ),
    );

    // Set a different name for the meeting.
    $this->meeting->set('label', 'Fancy meeting 2')->save();
    $this->mockHttpClientFactory(
      sprintf(
        'https://bigbluebuttonserver.com/api/create?name=Fancy+meeting+2&meetingID=4321&record=true&autoStartRecording=false&lockSettingsDisableCam=false&lockSettingsDisablePrivateChat=true&lockSettingsDisablePublicChat=false&logoutURL=%s&checksum=2cf229dd248bd5f4f11866ef7b9bd7a9b77a048328e212a68e2656106e44cee7',
        $front_url,
      ),
      $this->createTestResponseFromFile('createMeeting'),
    );
    $this->assertSameUrl(
      'https://bigbluebuttonserver.com/api/join?' .
        implode('&', [
          'meetingID=4321',
          'fullName=Bob',
          'role=VIEWER',
          'redirect=true',
          'checksum=330e84e2362846578a8d3247349bb785805481dfc8ab4c102261cc834c0c0652',
        ]),
      \Drupal::service(MeetingManagerInterface::class)->joinMeeting(
        $this->meeting,
        new MeetingAttendee($user_bob, MeetingAttendeeInterface::ATTENDEE_ROLE)
      ),
    );

    $this->meeting->set('backend_settings', [
      'allow_recording' => FALSE,
      // Setting autostart to true when record is false has no sense logically
      // and it's prevented in the UI. Here is done for the sake of testing all
      // the options.
      'auto_start_recording' => TRUE,
      'allow_webcams' => FALSE,
      'allow_public_chat' => FALSE,
      'allow_private_chat' => TRUE,
      'welcome_message' => 'Example welcome message',
    ])->save();
    $this->mockHttpClientFactory(
      sprintf(
        'https://bigbluebuttonserver.com/api/create?name=Fancy+meeting+2&meetingID=4321&record=false&autoStartRecording=true&welcome=Example+welcome+message&lockSettingsDisableCam=true&lockSettingsDisablePrivateChat=false&lockSettingsDisablePublicChat=true&logoutURL=%s&checksum=8dd924f69178ef81d82ca27846a7c8d54db8e7ef91da4d27afa47119079997fd',
        $front_url,
      ),
      $this->createTestResponseFromFile('createMeeting'),
    );
    $this->assertSameUrl(
      'https://bigbluebuttonserver.com/api/join?' .
      implode('&', [
        'meetingID=4321',
        'fullName=Bob',
        'role=VIEWER',
        'redirect=true',
        'checksum=330e84e2362846578a8d3247349bb785805481dfc8ab4c102261cc834c0c0652',
      ]),
      \Drupal::service(MeetingManagerInterface::class)->joinMeeting(
        $this->meeting,
        new MeetingAttendee($user_bob, MeetingAttendeeInterface::ATTENDEE_ROLE)
      ),
    );
  }

  /**
   * Test that the configured server algorithm is used in the client.
   */
  public function testHashingAlgorithm(): void {
    $user_bob = $this->createUser(name: 'Bob');

    $backend_config = $this->server->get('backend_config');
    $backend_config['algorithm'] = 'sha512';
    $this->server->set('backend_config', $backend_config)->save();

    $this->mockHttpClientFactory(
      'https://bigbluebuttonserver.com/api/create?name=Fancy+meeting&meetingID=4321&logoutURL=http%3A%2F%2Flocalhost%2F&record=true&autoStartRecording=false&lockSettingsDisableCam=false&lockSettingsDisablePrivateChat=true&lockSettingsDisablePublicChat=false&checksum=e542f22d63aeb971de1a8ad53a7fb202c3b3f0706fb123a4957a079829c467720fc31c27871173001dc0626c44a8344c007ba55e3511882cdc54281fb825a31f',
      $this->createTestResponseFromFile('createMeeting'),
    );

    $this->assertSame(
      'https://bigbluebuttonserver.com/api/join?' .
      implode('&', [
        'meetingID=4321',
        'fullName=Bob',
        'role=VIEWER',
        'redirect=true',
        'checksum=39b78c4a292a08f25643ad44ba8e3618c9cdc509e7c9485de35cadbbd5a8cf7387b5c77c1b80d2523d30f09a9b3cfbd3f764de9813d041fef87c156a29220c19',
      ]),
      \Drupal::service(MeetingManagerInterface::class)->joinMeeting(
        $this->meeting,
        new MeetingAttendee($user_bob, MeetingAttendeeInterface::ATTENDEE_ROLE)
      ),
    );

    $backend_config['algorithm'] = 'sha1';
    $this->server->set('backend_config', $backend_config)->save();

    $this->mockHttpClientFactory(
      'https://bigbluebuttonserver.com/api/create?name=Fancy+meeting&meetingID=4321&logoutURL=http%3A%2F%2Flocalhost%2F&record=true&autoStartRecording=false&lockSettingsDisableCam=false&lockSettingsDisablePrivateChat=true&lockSettingsDisablePublicChat=false&checksum=7ef7a1cb2a73fbba0788f332a768139df20f3158',
      $this->createTestResponseFromFile('createMeeting'),
    );
    $this->assertSame(
      'https://bigbluebuttonserver.com/api/join?' .
      implode('&', [
        'meetingID=4321',
        'fullName=Bob',
        'role=VIEWER',
        'redirect=true',
        'checksum=59703521ca3de45df96f09eb26e90b593f7d59fe',
      ]),
      \Drupal::service(MeetingManagerInterface::class)->joinMeeting(
        $this->meeting,
        new MeetingAttendee($user_bob, MeetingAttendeeInterface::ATTENDEE_ROLE)
      ),
    );
  }

}
