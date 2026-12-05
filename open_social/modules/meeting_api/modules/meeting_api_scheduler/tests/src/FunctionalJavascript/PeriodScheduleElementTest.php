<?php

declare(strict_types=1);

namespace Drupal\Tests\meeting_api_scheduler\FunctionalJavascript;

use Behat\Mink\Element\NodeElement;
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
 * Tests the period schedule element.
 *
 * @group meeting_api_scheduler
 */
class PeriodScheduleElementTest extends WebDriverTestBase {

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
    // Add another language to test translations.
    ConfigurableLanguage::createFromLangcode('es')->save();
    // Rebuild container to make sure that the language path processor is
    // picked up.
    // @see \Drupal\language\LanguageServiceProvider::register()
    $this->rebuildContainer();

    Server::create([
      'id' => 'foo_server',
      'label' => 'Foo server',
      'backend' => 'foo',
    ])->save();
    Server::create([
      'id' => 'bar_server',
      'label' => 'Bar server',
      'backend' => 'bar',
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
   * Tests the day view element rendering.
   */
  public function testDayElement(): void {
    $this->drupalLogin($this->createUser([
      'view any meeting_api server schedule',
    ]));
    $en_gb = \Drupal::languageManager()->getLanguage('en-gb');

    // When no meetings are available, no slots are taken.
    $period_url = Url::fromRoute('meeting_api_scheduler_test.period_schedule', [
      'server' => 'foo_server',
      'start' => '2025-08-27T09:00:00+00:00',
      'end' => '2025-08-27T10:00:00+00:00',
      'attendees' => 5,
      'calendar_view' => 'day',
    ], [
      'language' => $en_gb,
    ]);
    $this->drupalGet($period_url);

    // Wait for calendar initialization.
    $calendar = $this->assertCalendarInitialized();
    // No slots should be occupied.
    $this->assertCount(0, $this->getCalendarEvents($calendar));
    $this->assertEquals(['Wednesday, 27/08'], $this->getCalendarHeaderCellsText($calendar));

    // Create a single meeting for day, using the same UTC timezone as above.
    $this->createMeeting(
      $this->randomMachineName(),
      'foo_type',
      '2025-08-27T15:00:00',
      '2025-08-27T16:00:00',
      'UTC',
      5,
    );

    $this->drupalGet($period_url);
    $calendar = $this->assertCalendarInitialized();
    // The server capacity is set to 10, so no slots are marked as busy.
    // 5 users already booked + 5 for the current request.
    $this->assertCount(0, $this->getCalendarEvents($calendar));

    // Add another meeting at the same time for 1 more user.
    $this->createMeeting(
      $this->randomMachineName(),
      'foo_type',
      '2025-08-27T15:00:00',
      '2025-08-27T16:00:00',
      'UTC',
      1,
    );

    $this->drupalGet($period_url);
    $calendar = $this->assertCalendarInitialized();
    // The event is outside the meeting request timeframe passed, but only the
    // start date day is used for the visualization. So all the events of the
    // day are shown.
    $this->assertEquals([
      '15:00 - 16:00',
    ], $this->getMultipleElementsText($this->getCalendarEvents($calendar)));

    // Check that the slot is marked again as free if our meeting has only 4
    // attendees, since the total capacity used is 5+1.
    $this->drupalGet(Url::fromRoute('meeting_api_scheduler_test.period_schedule', [
      'server' => 'foo_server',
      'start' => '2025-08-27T09:00:00+00:00',
      'end' => '2025-08-27T10:00:00+00:00',
      'attendees' => 4,
      'calendar_view' => 'day',
    ], [
      'language' => $en_gb,
    ]));
    $calendar = $this->assertCalendarInitialized();
    $this->assertCount(0, $this->getCalendarEvents($calendar));

    // Block a period between 07:00 and 08:30 UTC for foo_server, and another
    // slot for bar_server.
    \Drupal::state()->set(StateBasedCollector::STATE_KEY, [
      'foo_server' => [
        // 07:00 to 8:30 UTC.
        '[2025-08-27T07:00:00+00:00, 2025-08-27T08:30:00+00:00[',
      ],
      'bar_server' => [
        // 22:00 to 00:00 (of the next day) UTC.
        '[2025-08-27T22:00:00+00:00, 2025-08-28T00:00:00+00:00[',
      ],
    ]);

    $this->drupalGet($period_url);
    $calendar = $this->assertCalendarInitialized();
    $this->assertEquals([
      '7:00 - 8:30',
      '15:00 - 16:00',
    ], $this->getMultipleElementsText($this->getCalendarEvents($calendar)));

    // Check that adjacent periods are rendered merged. This is not really the
    // element doing the work, but the collector system. Still we want to
    // check the visualization.
    $this->createMeeting(
      $this->randomMachineName(),
      'foo_type',
      '2025-08-27T16:00:00',
      '2025-08-27T17:00:00',
      'UTC',
      10,
    );
    $this->drupalGet($period_url);
    $calendar = $this->assertCalendarInitialized();
    $this->assertEquals([
      '7:00 - 8:30',
      '15:00 - 17:00',
    ], $this->getMultipleElementsText($this->getCalendarEvents($calendar)));

    // The timezone of the meeting start time determines the timezone used
    // to visualize the calendar.
    $period_url = Url::fromRoute('meeting_api_scheduler_test.period_schedule', [
      'server' => 'foo_server',
      'start' => '2025-08-27T09:00:00+02:00',
      'end' => '2025-08-27T12:00:00+00:00',
      'attendees' => 5,
      'calendar_view' => 'day',
    ], [
      'language' => $en_gb,
    ]);

    $this->drupalGet($period_url);
    $calendar = $this->assertCalendarInitialized();
    // Events are now rendered in Europe/Brussels (+2 hours) time.
    $this->assertEquals([
      '9:00 - 10:30',
      '17:00 - 19:00',
    ], $this->getMultipleElementsText($this->getCalendarEvents($calendar)));

    // Check another server for the same day.
    $this->drupalGet(Url::fromRoute('meeting_api_scheduler_test.period_schedule', [
      'server' => 'bar_server',
      'start' => '2025-08-27T09:00:00+00:00',
      'end' => '2025-08-27T12:00:00+00:00',
      'attendees' => 5,
      'calendar_view' => 'day',
    ], [
      'language' => $en_gb,
    ]));
    $calendar = $this->assertCalendarInitialized();
    $this->assertEquals([
      '22:00 - 0:00',
    ], $this->getMultipleElementsText($this->getCalendarEvents($calendar)));

    // Check the next day, 28/08, on the bar_server.
    $this->drupalGet(Url::fromRoute('meeting_api_scheduler_test.period_schedule', [
      'server' => 'bar_server',
      'start' => '2025-08-28T09:00:00+00:00',
      'end' => '2025-08-28T12:00:00+00:00',
      'attendees' => 5,
      'calendar_view' => 'day',
    ], [
      'language' => $en_gb,
    ]));
    $calendar = $this->assertCalendarInitialized();
    // No slots should be occupied.
    $this->assertCount(0, $this->getCalendarEvents($calendar));
    $this->assertEquals(['Thursday, 28/08'], $this->getCalendarHeaderCellsText($calendar));

    // Change the timezone to +1. The previous day event, which finished at
    // 00:00 UTC, will now overflow to this day.
    $this->drupalGet(Url::fromRoute('meeting_api_scheduler_test.period_schedule', [
      'server' => 'bar_server',
      'start' => '2025-08-28T09:00:00+01:00',
      'end' => '2025-08-28T12:00:00+01:00',
      'attendees' => 5,
      'calendar_view' => 'day',
    ], [
      'language' => $en_gb,
    ]));
    $calendar = $this->assertCalendarInitialized();
    $this->assertEquals([
      '0:00 - 1:00',
    ], $this->getMultipleElementsText($this->getCalendarEvents($calendar)));

    // Visit the page in another languages, to check that translations and
    // formats are applied.
    // First, American English format, the default for "en" with Selenium.
    $url = Url::fromRoute('meeting_api_scheduler_test.period_schedule', [
      'server' => 'foo_server',
      'start' => '2025-08-27T09:00:00+00:00',
      'end' => '2025-08-27T10:00:00+00:00',
      'attendees' => 5,
      'calendar_view' => 'day',
    ]);
    $this->drupalGet($url);
    $calendar = $this->assertCalendarInitialized();
    $this->assertEquals(['Wednesday, 8/27'], $this->getCalendarHeaderCellsText($calendar));
    $this->assertEquals([
      '7:00 - 8:30',
      '3:00 - 5:00',
    ], $this->getMultipleElementsText($this->getCalendarEvents($calendar)));

    // Now with the interface language in Spanish.
    $this->drupalGet($url, [
      'language' => \Drupal::languageManager()->getLanguage('es'),
    ]);
    $this->drupalGet($url);
    $calendar = $this->assertCalendarInitialized();
    $this->assertEquals(['miércoles, 27/8'], $this->getCalendarHeaderCellsText($calendar));
    $this->assertEquals([
      '7:00 - 8:30',
      '15:00 - 17:00',
    ], $this->getMultipleElementsText($this->getCalendarEvents($calendar)));
  }

  /**
   * Tests the previous/next controls functionality.
   */
  public function testPrevNextControls(): void {
    $this->drupalLogin($this->createUser([
      'view any meeting_api server schedule',
    ]));

    \Drupal::state()->set(StateBasedCollector::STATE_KEY, [
      'foo_server' => [
        // Two reservations on the 7th of November.
        '[2025-11-07T15:00:00+00:00, 2025-11-07T15:30:00+00:00[',
        '[2025-11-07T16:00:00+00:00, 2025-11-07T17:00:00+00:00[',
        // Two reservations on the 6th of November.
        '[2025-11-06T08:00:00+00:00, 2025-11-06T09:00:00+00:00[',
        '[2025-11-06T18:00:00+00:00, 2025-11-06T19:45:00+00:00[',
        // One reservation on the 8th of November.
        '[2025-11-08T10:00:00+00:00, 2025-11-08T10:40:00+00:00[',
      ],
    ]);

    $this->drupalGet('/en-gb/period-schedule/day/prev-next');
    $calendar = $this->assertCalendarInitialized(has_header: TRUE);

    $assert_session = $this->assertSession();
    $this->assertEquals(['Friday, 07/11'], $this->getCalendarHeaderCellsText($calendar));
    $this->assertEquals([
      '15:00 - 15:30',
      '16:00 - 17:00',
    ], $this->getMultipleElementsText($this->getCalendarEvents($calendar)));

    // Press the previous day button in the header.
    $toolbar = $assert_session->elementExists('css', '.fc-header-toolbar', $calendar);
    $assert_session->elementExists('css', 'button[title="Previous day"]', $toolbar)->press();

    $this->waitForFetchRequest();
    $this->assertEquals(['Thursday, 06/11'], $this->getCalendarHeaderCellsText($calendar));
    $this->assertEquals([
      '8:00 - 9:00',
      '18:00 - 19:45',
    ], $this->getMultipleElementsText($this->getCalendarEvents($calendar)));

    // Go to the 8th of November.
    $next_day_button = $assert_session->elementExists('css', 'button[title="Next day"]', $toolbar);
    $next_day_button->press();
    $next_day_button->press();
    $this->waitForFetchRequest(2);
    $this->assertEquals(['Saturday, 08/11'], $this->getCalendarHeaderCellsText($calendar));
    $this->assertEquals([
      '10:00 - 10:40',
    ], $this->getMultipleElementsText($this->getCalendarEvents($calendar)));

    // Go to the 9th of November. No events are expected here.
    $next_day_button->press();
    $this->waitForFetchRequest();
    $this->assertEquals(['Sunday, 09/11'], $this->getCalendarHeaderCellsText($calendar));
    $this->assertEmpty($this->getCalendarEvents($calendar));

    // Test that timezones are taken into consideration.
    $this->drupalGet('/en-gb/period-schedule/day/prev-next/timezone');
    $calendar = $this->assertCalendarInitialized(has_header: TRUE);
    $this->assertEquals(['Friday, 07/11'], $this->getCalendarHeaderCellsText($calendar));
    $this->assertEquals([
      '16:00 - 16:30',
      '17:00 - 18:00',
    ], $this->getMultipleElementsText($this->getCalendarEvents($calendar)));

    $next_day_button->press();
    $this->waitForFetchRequest();
    $this->assertEquals(['Saturday, 08/11'], $this->getCalendarHeaderCellsText($calendar));
    $this->assertEquals([
      '11:00 - 11:40',
    ], $this->getMultipleElementsText($this->getCalendarEvents($calendar)));
  }

  /**
   * Tests excluding one meeting in a period schedule element.
   */
  public function testExcludeMeeting(): void {
    $this->drupalLogin($this->createUser([
      'view any meeting_api server schedule',
    ]));

    $meeting_one = $this->createMeeting(
      $this->randomMachineName(),
      'foo_type',
      '2025-11-17T13:00:00',
      '2025-11-17T14:00:00',
      'UTC',
      8,
    );
    $meeting_two = $this->createMeeting(
      $this->randomMachineName(),
      'foo_type',
      '2025-11-17T18:00:00',
      '2025-11-17T19:00:00',
      'UTC',
      8,
    );

    // Do a safety check to see the above meetings showing in the calendar.
    $en_gb = \Drupal::languageManager()->getLanguage('en-gb');
    $period_url = Url::fromRoute('meeting_api_scheduler_test.period_schedule', [
      'server' => 'foo_server',
      'start' => '2025-11-17T13:00:00+00:00',
      'end' => '2025-11-17T13:00:00+00:00',
      'attendees' => 3,
      'calendar_view' => 'day',
    ], [
      'language' => $en_gb,
    ]);
    $this->drupalGet($period_url);

    $calendar = $this->assertCalendarInitialized();
    $this->assertEquals(['Monday, 17/11'], $this->getCalendarHeaderCellsText($calendar));
    $this->assertEquals([
      '13:00 - 14:00',
      '18:00 - 19:00',
    ], $this->getMultipleElementsText($this->getCalendarEvents($calendar)));

    // Exclude the first meeting.
    $this->drupalGet(Url::fromRoute(
      'meeting_api_scheduler_test.period_schedule.exclude_meeting',
      ['meeting' => $meeting_one->id()],
      ['language' => $en_gb],
    ));
    $calendar = $this->assertCalendarInitialized();
    $this->assertEquals(['Monday, 17/11'], $this->getCalendarHeaderCellsText($calendar));
    // The slot occupied by the first meeting is now free.
    $this->assertEquals([
      '18:00 - 19:00',
    ], $this->getMultipleElementsText($this->getCalendarEvents($calendar)));

    // Test with the second meeting.
    $this->drupalGet(Url::fromRoute(
      'meeting_api_scheduler_test.period_schedule.exclude_meeting',
      ['meeting' => $meeting_two->id()],
      ['language' => $en_gb],
    ));
    $calendar = $this->assertCalendarInitialized();
    $this->assertEquals(['Monday, 17/11'], $this->getCalendarHeaderCellsText($calendar));
    // The slot occupied by the first meeting is now free.
    $this->assertEquals([
      '13:00 - 14:00',
    ], $this->getMultipleElementsText($this->getCalendarEvents($calendar)));
  }

  /**
   * Tests multiple instances of period schedule elements in the same page.
   */
  public function testMultipleInstances(): void {
    $this->drupalLogin($this->createUser([
      'view any meeting_api server schedule',
    ]));

    // Create two meetings for the 7th November.
    $this->createMeeting(
      $this->randomMachineName(),
      'foo_type',
      '2025-11-07T13:00:00',
      '2025-11-07T14:00:00',
      'UTC',
      3,
    );
    $this->createMeeting(
      $this->randomMachineName(),
      'foo_type',
      '2025-11-07T18:00:00',
      '2025-11-07T19:00:00',
      'UTC',
      7,
    );
    // And two meetings for the 8th November.
    $this->createMeeting(
      $this->randomMachineName(),
      'foo_type',
      '2025-11-08T10:30:00',
      '2025-11-08T10:45:00',
      'UTC',
      10,
    );
    $this->createMeeting(
      $this->randomMachineName(),
      'foo_type',
      '2025-11-08T12:00:00',
      '2025-11-08T13:00:00',
      'UTC',
      6,
    );

    $this->drupalGet('/en-gb/period-schedule/double-instance');
    // Two fetch requests should be triggered, one per instance.
    $this->waitForFetchRequest(2);
    // Our ::assertCalendarInitialized() asserts only one calendar at a time.
    // We duplicate some of its code here to assert the initialization.
    $assert_session = $this->assertSession();
    $calendars = $this->getSession()->getPage()->findAll('css', '.period-schedule.fc[data-once="period-schedule"]');
    $this->assertCount(2, $calendars);
    $assert_session->elementsCount('css', '.fc-header-toolbar', 2);

    // The first period schedule element has a meeting request for 8 people.
    // This means that the slots of the meetings created above are both marked
    // as full.
    $this->assertEquals(['Friday, 07/11'], $this->getCalendarHeaderCellsText($calendars[0]));
    $this->assertEquals([
      '13:00 - 14:00',
      '18:00 - 19:00',
    ], $this->getMultipleElementsText($this->getCalendarEvents($calendars[0])));
    // The second period schedule has a meeting request for 4 people. Only the
    // slot occupied by the meeting for 7 people above will be marked as full.
    $this->assertEquals(['Friday, 07/11'], $this->getCalendarHeaderCellsText($calendars[1]));
    $this->assertEquals([
      '18:00 - 19:00',
    ], $this->getMultipleElementsText($this->getCalendarEvents($calendars[1])));

    // Use the next day control of the first calendar.
    $assert_session->elementExists('css', 'button[title="Next day"]', $calendars[0])->press();
    $this->waitForFetchRequest();
    // The content of the first calendar has been updated.
    $this->assertEquals(['Saturday, 08/11'], $this->getCalendarHeaderCellsText($calendars[0]));
    $this->assertEquals([
      '10:30 - 10:45',
      '12:00 - 13:00',
    ], $this->getMultipleElementsText($this->getCalendarEvents($calendars[0])));
    // The second calendar didn't change.
    $this->assertEquals(['Friday, 07/11'], $this->getCalendarHeaderCellsText($calendars[1]));
    $this->assertEquals([
      '18:00 - 19:00',
    ], $this->getMultipleElementsText($this->getCalendarEvents($calendars[1])));
    // Change to the next day in the second calendar.
    $assert_session->elementExists('css', 'button[title="Next day"]', $calendars[1])->press();
    $this->waitForFetchRequest();
    // The content of the first calendar didn't change.
    $this->assertEquals(['Saturday, 08/11'], $this->getCalendarHeaderCellsText($calendars[0]));
    $this->assertEquals([
      '10:30 - 10:45',
      '12:00 - 13:00',
    ], $this->getMultipleElementsText($this->getCalendarEvents($calendars[0])));
    // The second calendar was updated.
    $this->assertEquals(['Saturday, 08/11'], $this->getCalendarHeaderCellsText($calendars[1]));
    $this->assertEquals([
      '10:30 - 10:45',
    ], $this->getMultipleElementsText($this->getCalendarEvents($calendars[1])));

    // Check that two instances are stored in the global Drupal JS variable.
    $instance_uuids = array_map(
      static fn (NodeElement $element): string => $element->getAttribute('data-instance-uuid'),
      $calendars,
    );

    // Verify that instances are unique.
    [$instance_one_exists, $instance_two_exists, $instances_are_unique] = $this->getSession()->evaluateScript(<<<JS
(function(){
  const instance_one = Drupal.meetingPeriodScheduleInstances.get('{$instance_uuids[0]}');
  const instance_two = Drupal.meetingPeriodScheduleInstances.get('{$instance_uuids[1]}');

  return [
    instance_one !== undefined,
    instance_two !== undefined,
    instance_one !== instance_two
  ];
})()
JS);

    $this->assertTrue($instance_one_exists, 'Could not find the first instance of the calendar.');
    $this->assertTrue($instance_two_exists, 'Could not find the second instance of the calendar.');
    $this->assertTrue($instances_are_unique, 'Calendar instances are not unique.');

    // Test two elements with different dates and timezones.
    $this->drupalGet('/en-gb/period-schedule/double-instance/different-date');
    $this->waitForFetchRequest(2);
    $calendars = $this->getSession()->getPage()->findAll('css', '.period-schedule.fc[data-once="period-schedule"]');
    $this->assertCount(2, $calendars);
    $assert_session->elementsCount('css', '.fc-header-toolbar', 2);

    $this->assertEquals(['Friday, 07/11'], $this->getCalendarHeaderCellsText($calendars[0]));
    $this->assertEquals([
      '13:00 - 14:00',
      '18:00 - 19:00',
    ], $this->getMultipleElementsText($this->getCalendarEvents($calendars[0])));
    $this->assertEquals(['Saturday, 08/11'], $this->getCalendarHeaderCellsText($calendars[1]));
    // Only the slot occupied by the third meeting created above is marked as
    // full. The times are shifted one hour because the period element uses a
    // +1h timezone.
    $this->assertEquals([
      '11:30 - 11:45',
    ], $this->getMultipleElementsText($this->getCalendarEvents($calendars[1])));
    // Change to the previous day of the second calendar.
    $assert_session->elementExists('css', 'button[title="Previous day"]', $calendars[1])->press();
    $this->waitForFetchRequest();
    $this->assertEquals(['Friday, 07/11'], $this->getCalendarHeaderCellsText($calendars[0]));
    $this->assertEquals([
      '13:00 - 14:00',
      '18:00 - 19:00',
    ], $this->getMultipleElementsText($this->getCalendarEvents($calendars[0])));
    $this->assertEquals(['Friday, 07/11'], $this->getCalendarHeaderCellsText($calendars[1]));
    $this->assertEquals([
      '19:00 - 20:00',
    ], $this->getMultipleElementsText($this->getCalendarEvents($calendars[1])));

    // Check that the first calendar retains the correct timezone.
    $assert_session->elementExists('css', 'button[title="Next day"]', $calendars[0])->press();
    $this->waitForFetchRequest();
    // The content of the first calendar has been updated.
    $this->assertEquals(['Saturday, 08/11'], $this->getCalendarHeaderCellsText($calendars[0]));
    $this->assertEquals([
      '10:30 - 10:45',
      '12:00 - 13:00',
    ], $this->getMultipleElementsText($this->getCalendarEvents($calendars[0])));
    $this->assertEquals(['Friday, 07/11'], $this->getCalendarHeaderCellsText($calendars[1]));
    $this->assertEquals([
      '19:00 - 20:00',
    ], $this->getMultipleElementsText($this->getCalendarEvents($calendars[1])));
  }

  /**
   * Tests the day header format setting.
   */
  public function testDayHeaderFormatSetting(): void {
    $this->drupalLogin($this->createUser([
      'view any meeting_api server schedule',
    ]));

    $this->drupalGet('/en-gb/period-schedule/day/day-header-format');
    $calendar = $this->assertCalendarInitialized();
    $this->assertEquals(['Thu 05/02'], $this->getCalendarHeaderCellsText($calendar));
  }

}
