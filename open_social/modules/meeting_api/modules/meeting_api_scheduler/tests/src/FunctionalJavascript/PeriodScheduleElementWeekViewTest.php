<?php

declare(strict_types=1);

namespace Drupal\Tests\meeting_api_scheduler\FunctionalJavascript;

use Drupal\Core\Url;
use Drupal\FunctionalJavascriptTests\WebDriverTestBase;
use Drupal\language\Entity\ConfigurableLanguage;
use Drupal\meeting_api\Entity\MeetingType;
use Drupal\meeting_api\Entity\Server;
use Drupal\meeting_api_scheduler\Entity\TimeConstraint;
use Drupal\meeting_api_scheduler_test\StateBasedCollector;
use Drupal\Tests\meeting_api\Traits\MeetingCreationTrait;
use Drupal\Tests\meeting_api_scheduler\Traits\PeriodScheduleCalendarTrait;

/**
 * Tests the period schedule element in week view mode.
 *
 * @group meeting_api_scheduler
 */
class PeriodScheduleElementWeekViewTest extends WebDriverTestBase {

  use MeetingCreationTrait;
  use PeriodScheduleCalendarTrait;

  /**
   * {@inheritdoc}
   */
  protected $defaultTheme = 'stark';

  /**
   * {@inheritdoc}
   */
  protected static $modules = [
    'language',
    'meeting_api_scheduler_test',
    'meeting_api_test',
  ];

  /**
   * {@inheritdoc}
   */
  protected function setUp(): void {
    parent::setUp();

    // Use British English so that 24-hours format is used for times.
    // American English format for the event doesn't include an AM-PM indication
    // for each drawn event, so it's difficult to test that the correct times
    // are rendered.
    ConfigurableLanguage::createFromLangcode('en-gb')->save();
    // Rebuild container to make sure that the language path processor is
    // picked up.
    // @see \Drupal\language\LanguageServiceProvider::register()
    $this->rebuildContainer();

    Server::create([
      'id' => 'foo_server',
      'label' => 'Foo server',
      'backend' => 'foo',
    ])->save();

    // Limit the foo server to 10 concurrent users.
    TimeConstraint::create([
      'id' => 'capacity_constraint',
      'label' => 'Capacity constraint',
      'server_id' => 'foo_server',
      'plugin_id' => 'server_capacity',
      'plugin_config' => [
        'users_limit' => 10,
      ],
    ])->save();

    MeetingType::create([
      'id' => 'foo_type',
      'label' => 'Foo type',
      'server_id' => 'foo_server',
    ])->save();
  }

  /**
   * Tests the week view element rendering.
   */
  public function testWeekElement(): void {
    $this->drupalLogin($this->createUser([
      'view any meeting_api server schedule',
    ]));
    $en_gb = \Drupal::languageManager()->getLanguage('en-gb');

    // When no meetings are available, no slots are taken.
    // Using a date in the middle of the week (Wednesday).
    $period_url = Url::fromRoute('meeting_api_scheduler_test.period_schedule', [
      'server' => 'foo_server',
      'start' => '2025-11-05T09:00:00+00:00',
      'end' => '2025-11-05T10:00:00+00:00',
      'attendees' => 5,
      'calendar_view' => 'week',
    ], [
      'language' => $en_gb,
    ]);
    $this->drupalGet($period_url);

    $calendar = $this->assertCalendarInitialized();
    // No slots should be occupied.
    $this->assertCount(0, $this->getCalendarEvents($calendar));
    // The week view header should show all seven days in the same format as day
    // view.
    $this->assertSame([
      'Sunday, 02/11',
      'Monday, 03/11',
      'Tuesday, 04/11',
      'Wednesday, 05/11',
      'Thursday, 06/11',
      'Friday, 07/11',
      'Saturday, 08/11',
    ], $this->getCalendarHeaderCellsText($calendar));

    // Create a meeting on Wednesday 5th November.
    $this->createMeeting(
      $this->randomMachineName(),
      'foo_type',
      '2025-11-05T15:00:00',
      '2025-11-05T16:00:00',
      'UTC',
      6,
    );

    $this->drupalGet($period_url);
    $calendar = $this->assertCalendarInitialized();
    // The event should be visible in the week view.
    $this->assertEquals([
      '2025-11-05' => ['15:00 - 16:00'],
    ], array_map($this->getMultipleElementsText(...), $this->getCalendarWeekEvents($calendar)));

    // Create another meeting on Friday 7th November.
    $this->createMeeting(
      $this->randomMachineName(),
      'foo_type',
      '2025-11-07T10:00:00',
      '2025-11-07T11:30:00',
      'UTC',
      8,
    );

    $this->drupalGet($period_url);
    $calendar = $this->assertCalendarInitialized();
    // Both events should be visible in the same week view.
    $this->assertEquals([
      '2025-11-05' => ['15:00 - 16:00'],
      '2025-11-07' => ['10:00 - 11:30'],
    ], array_map($this->getMultipleElementsText(...), $this->getCalendarWeekEvents($calendar)));

    // Block a period using the state-based collector on Monday 3rd November.
    \Drupal::state()->set(StateBasedCollector::STATE_KEY, [
      'foo_server' => [
        // Block 08:00 to 09:30 UTC on Monday.
        '[2025-11-03T08:00:00+00:00, 2025-11-03T09:30:00+00:00[',
      ],
    ]);

    $this->drupalGet($period_url);
    $calendar = $this->assertCalendarInitialized();
    // Three events should now be visible: the blocked slot and the two
    // meetings.
    $this->assertEquals([
      '2025-11-03' => ['8:00 - 9:30'],
      '2025-11-05' => ['15:00 - 16:00'],
      '2025-11-07' => ['10:00 - 11:30'],
    ], array_map($this->getMultipleElementsText(...), $this->getCalendarWeekEvents($calendar)));

    // Test that multiple events are shown in the same day.
    \Drupal::state()->set(StateBasedCollector::STATE_KEY, [
      'foo_server' => [
        '[2025-11-03T08:00:00+00:00, 2025-11-03T09:30:00+00:00[',
        '[2025-11-03T16:00:00+00:00, 2025-11-03T17:30:00+00:00[',
      ],
    ]);

    $this->drupalGet($period_url);
    $calendar = $this->assertCalendarInitialized();
    // Three events should now be visible: the blocked slot and the two
    // meetings.
    $this->assertEquals([
      '2025-11-03' => [
        '8:00 - 9:30',
        '16:00 - 17:30',
      ],
      '2025-11-05' => ['15:00 - 16:00'],
      '2025-11-07' => ['10:00 - 11:30'],
    ], array_map($this->getMultipleElementsText(...), $this->getCalendarWeekEvents($calendar)));

    // Test events that overflow through days.
    \Drupal::state()->set(StateBasedCollector::STATE_KEY, [
      'foo_server' => [
        '[2025-11-07T23:00:00+00:00, 2025-11-08T09:30:00+00:00[',
      ],
    ]);

    $this->drupalGet($period_url);
    $calendar = $this->assertCalendarInitialized();
    $this->assertEquals([
      '2025-11-05' => ['15:00 - 16:00'],
      '2025-11-07' => [
        '10:00 - 11:30',
        '23:00 - 0:00',
      ],
      '2025-11-08' => ['0:00 - 9:30'],
    ], array_map($this->getMultipleElementsText(...), $this->getCalendarWeekEvents($calendar)));
  }

  /**
   * Tests the previous/next week controls functionality.
   */
  public function testWeekPrevNextControls(): void {
    $this->drupalLogin($this->createUser([
      'view any meeting_api server schedule',
    ]));

    \Drupal::state()->set(StateBasedCollector::STATE_KEY, [
      'foo_server' => [
        // Two reservations in the week of Nov 3-9 (the initial week).
        '[2025-11-05T15:00:00+00:00, 2025-11-05T15:30:00+00:00[',
        '[2025-11-07T16:00:00+00:00, 2025-11-07T17:00:00+00:00[',
        // Three reservations in the previous week (Oct 27 - Nov 2).
        '[2025-10-28T08:00:00+00:00, 2025-10-28T09:00:00+00:00[',
        '[2025-10-31T13:00:00+00:00, 2025-10-31T14:00:00+00:00[',
        '[2025-10-31T18:00:00+00:00, 2025-10-31T19:45:00+00:00[',
        // One reservation in the next week (Nov 10-16).
        '[2025-11-12T10:00:00+00:00, 2025-11-12T10:40:00+00:00[',
      ],
    ]);

    $this->drupalGet('/en-gb/period-schedule/week/prev-next');
    $calendar = $this->assertCalendarInitialized(has_header: TRUE);

    $assert_session = $this->assertSession();
    $this->assertSame([
      'Sunday, 02/11',
      'Monday, 03/11',
      'Tuesday, 04/11',
      'Wednesday, 05/11',
      'Thursday, 06/11',
      'Friday, 07/11',
      'Saturday, 08/11',
    ], $this->getCalendarHeaderCellsText($calendar));

    // Initial week should show the two reservations from Nov 3-9.
    $this->assertEquals([
      '2025-11-05' => ['15:00 - 15:30'],
      '2025-11-07' => ['16:00 - 17:00'],
    ], array_map($this->getMultipleElementsText(...), $this->getCalendarWeekEvents($calendar)));

    // Press the previous week button in the header.
    $toolbar = $assert_session->elementExists('css', '.fc-header-toolbar', $calendar);
    $assert_session->elementExists('css', 'button[title="Previous week"]', $toolbar)->press();

    $this->waitForFetchRequest();
    $this->assertSame([
      'Sunday, 26/10',
      'Monday, 27/10',
      'Tuesday, 28/10',
      'Wednesday, 29/10',
      'Thursday, 30/10',
      'Friday, 31/10',
      'Saturday, 01/11',
    ], $this->getCalendarHeaderCellsText($calendar));

    // Previous week (Oct 27 - Nov 2) should show three reservations.
    $this->assertEquals([
      '2025-10-28' => ['8:00 - 9:00'],
      '2025-10-31' => [
        '13:00 - 14:00',
        '18:00 - 19:45',
      ],
    ], array_map($this->getMultipleElementsText(...), $this->getCalendarWeekEvents($calendar)));

    // Go to the next week twice (back to original, then to Nov 10-16).
    $next_week_button = $assert_session->elementExists('css', 'button[title="Next week"]', $toolbar);
    $next_week_button->press();
    $next_week_button->press();
    $this->waitForFetchRequest(2);
    $this->assertSame([
      'Sunday, 09/11',
      'Monday, 10/11',
      'Tuesday, 11/11',
      'Wednesday, 12/11',
      'Thursday, 13/11',
      'Friday, 14/11',
      'Saturday, 15/11',
    ], $this->getCalendarHeaderCellsText($calendar));
    $this->assertEquals([
      '2025-11-12' => ['10:00 - 10:40'],
    ], array_map($this->getMultipleElementsText(...), $this->getCalendarWeekEvents($calendar)));

    // Go to the following week (Nov 17-23). No events are expected here.
    $next_week_button->press();
    $this->waitForFetchRequest();
    $this->assertSame([
      'Sunday, 16/11',
      'Monday, 17/11',
      'Tuesday, 18/11',
      'Wednesday, 19/11',
      'Thursday, 20/11',
      'Friday, 21/11',
      'Saturday, 22/11',
    ], $this->getCalendarHeaderCellsText($calendar));
    $this->assertEmpty($this->getCalendarWeekEvents($calendar));

    // Test that timezones are taken into consideration.
    $this->drupalGet('/en-gb/period-schedule/week/prev-next/timezone');
    $calendar = $this->assertCalendarInitialized(has_header: TRUE);
    $this->assertSame([
      'Sunday, 02/11',
      'Monday, 03/11',
      'Tuesday, 04/11',
      'Wednesday, 05/11',
      'Thursday, 06/11',
      'Friday, 07/11',
      'Saturday, 08/11',
    ], $this->getCalendarHeaderCellsText($calendar));
    // Initial week should show the two reservations, shifted by +1h.
    $this->assertEquals([
      '2025-11-05' => ['16:00 - 16:30'],
      '2025-11-07' => ['17:00 - 18:00'],
    ], array_map($this->getMultipleElementsText(...), $this->getCalendarWeekEvents($calendar)));

    // Navigate to next week and verify timezone is preserved.
    $toolbar = $assert_session->elementExists('css', '.fc-header-toolbar', $calendar);
    $next_week_button = $assert_session->elementExists('css', 'button[title="Next week"]', $toolbar);
    $next_week_button->press();
    $this->waitForFetchRequest();
    $this->assertSame([
      'Sunday, 09/11',
      'Monday, 10/11',
      'Tuesday, 11/11',
      'Wednesday, 12/11',
      'Thursday, 13/11',
      'Friday, 14/11',
      'Saturday, 15/11',
    ], $this->getCalendarHeaderCellsText($calendar));
    $this->assertEquals([
      '2025-11-12' => ['11:00 - 11:40'],
    ], array_map($this->getMultipleElementsText(...), $this->getCalendarWeekEvents($calendar)));
  }

  /**
   * Tests the day header format setting.
   */
  public function testDayHeaderFormatSetting(): void {
    $this->drupalLogin($this->createUser([
      'view any meeting_api server schedule',
    ]));

    $this->drupalGet('/en-gb/period-schedule/week/day-header-format');
    $calendar = $this->assertCalendarInitialized();
    $this->assertEquals([
      'Sun 01/02',
      'Mon 02/02',
      'Tue 03/02',
      'Wed 04/02',
      'Thu 05/02',
      'Fri 06/02',
      'Sat 07/02',
    ], $this->getCalendarHeaderCellsText($calendar));
  }

}
