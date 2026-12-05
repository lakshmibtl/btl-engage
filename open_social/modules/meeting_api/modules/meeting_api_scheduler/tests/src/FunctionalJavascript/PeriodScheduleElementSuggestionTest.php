<?php

declare(strict_types=1);

namespace Drupal\Tests\meeting_api_scheduler\FunctionalJavascript;

use Drupal\FunctionalJavascriptTests\WebDriverTestBase;
use Drupal\language\Entity\ConfigurableLanguage;
use Drupal\meeting_api\Entity\MeetingType;
use Drupal\meeting_api\Entity\Server;
use Drupal\meeting_api_scheduler\Entity\TimeConstraint;
use Drupal\meeting_api_scheduler_test\StateBasedCollector;
use Drupal\Tests\meeting_api_scheduler\Traits\PeriodScheduleCalendarTrait;

/**
 * Tests the period schedule element suggestion functionality.
 *
 * @group meeting_api_scheduler
 */
class PeriodScheduleElementSuggestionTest extends WebDriverTestBase {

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
   * Tests the suggestion interaction.
   */
  public function testSuggestionInteraction(): void {
    \Drupal::state()->set(StateBasedCollector::STATE_KEY, [
      'foo_server' => [
        // Block two slots on the 18th November.
        // The first one from 10:00 to 12:10.
        '[2025-11-18T10:00:00+00:00, 2025-11-18T12:10:00+00:00[',
        // The second one from 13:00 to 13:30.
        '[2025-11-18T13:00:00+00:00, 2025-11-18T13:30:00+00:00[',
      ],
    ]);

    $this->drupalLogin($this->createUser([
      'view any meeting_api server schedule',
    ]));

    $this->drupalGet('/en-gb/period-schedule/draggable');
    $calendar = $this->assertCalendarInitialized(has_header: TRUE);

    $this->assertEquals(['Tuesday, 18/11'], $this->getCalendarHeaderCellsText($calendar));
    $events = $this->getCalendarEvents($calendar);
    // The desired timeframe was between 11:00 and 12:00, but that slot was
    // occupied by the first blocked slot above. Later on in the day, the first
    // available slot would have been at 13.30, so 2h30m after the desired
    // start. Between the blocked slots there is only 50 minutes, so the system
    // suggested a meeting slot from 9:00 to 10:00.
    $this->assertEquals([
      '9:00 - 10:00',
      '10:00 - 12:10',
      '13:00 - 13:30',
    ], $this->getMultipleElementsText($events));
    // The first event is the suggested slot, and it is draggable and in black.
    $this->assertTrue($events[0]->hasClass('fc-event-draggable'), 'Event is not draggable.');
    $this->assertTrue($events[0]->hasClass('fc-event-resizable'), 'Event is not resizable.');
    // The other events should not have either of those classes.
    $this->assertFalse($events[1]->hasClass('fc-event-draggable'), 'Event should not be draggable.');
    $this->assertFalse($events[1]->hasClass('fc-event-resizable'), 'Event should not be resizable.');
    $this->assertFalse($events[2]->hasClass('fc-event-draggable'), 'Event should not be draggable.');
    $this->assertFalse($events[2]->hasClass('fc-event-resizable'), 'Event should not be resizable.');

    // Test that we can drag the event to later in the day.
    $assert_session = $this->assertSession();
    $events[0]->dragTo($assert_session->elementExists('css', '.fc-timegrid-slot-lane[data-time="14:30:00"]'));
    [$selection_uuid, $selection_start_timestamp, $selection_end_timestamp] = $this->assertSelectionChangeEventTriggered();

    $events = $this->getCalendarEvents($calendar);
    // Our suggested slot should have been moved to the last position.
    // Unfortunately due to the small snap duration of 10 minutes, moving the
    // element precisely is not possible to my best knowledge at this moment.
    // Therefore, we pop this element out, and we run a best effort assertion on
    // it later.
    $suggestion = array_pop($events);
    $this->assertEquals([
      '10:00 - 12:10',
      '13:00 - 13:30',
    ], $this->getMultipleElementsText($events));

    // Helper method to change a date day.
    $fn_set_day = static fn (\DateTimeImmutable $date, \DateTimeImmutable $baseline): \DateTimeImmutable => $date->setDate(
      (int) $baseline->format('Y'),
      (int) $baseline->format('m'),
      (int) $baseline->format('d'),
    );

    // Create a date with the expected minimum time. The date is set correctly
    // to the calendar day.
    $minimum_expected_time = \DateTimeImmutable::createFromFormat(\DateTimeImmutable::ATOM, '2025-11-18T13:30:00+00:00');

    // Create a date object using the time parsed from the event element text.
    [$start_string, $end_string] = explode(' - ', $this->getElementText($suggestion));
    $start_time = $fn_set_day(
      \DateTimeImmutable::createFromFormat('H:i', $start_string, new \DateTimeZone('UTC')),
      $minimum_expected_time,
    );
    $end_time = $fn_set_day(
      \DateTimeImmutable::createFromFormat('H:i', $end_string, new \DateTimeZone('UTC')),
      $minimum_expected_time,
    );

    $this->assertGreaterThan($minimum_expected_time, $start_time);
    // We check that the slot is still 1 hour.
    $this->assertEquals(3600, $end_time->getTimestamp() - $start_time->getTimestamp());

    // Assert that the event was launched with the correct data.
    $this->assertSame($calendar->getAttribute('data-instance-uuid'), $selection_uuid);
    // To compare the UNIX timestamp stored, we create a base day variable
    // with the request day, and then change the target time accordingly.
    $this->assertSame(
      $minimum_expected_time->setTime((int) $start_time->format('H'), (int) $start_time->format('i'))->getTimestamp(),
      $selection_start_timestamp,
    );
    $this->assertSame(
      $minimum_expected_time->setTime((int) $end_time->format('H'), (int) $end_time->format('i'))->getTimestamp(),
      $selection_end_timestamp,
    );

    // Test that the slot can be resized.
    // Due to the automatic scrolling built-in the dragTo() and similar methods,
    // we cannot achieve a proper scrolling without directly invoking webdriver
    // methods. To make it work in W3C-compatible and non-compatible webdriver
    // sessions, we would need to duplicate a lot of code. And even so, there is
    // a high chance the tests might randomly fail with time.
    // You can find an example on how this was achieved on W3C-compatible
    // sessions in the GIT history of this file.
    // Let's simply check that the resizer element is present.
    $assert_session->elementExists('css', '.fc-event-resizer-end', $suggestion);

    // Execute one more drag operation.
    $suggestion->dragTo($assert_session->elementExists('css', '.fc-timegrid-slot-lane[data-time="16:30:00"]'));
    [$new_selection_uuid, $new_selection_start_timestamp, $new_selection_end_timestamp] = $this->assertSelectionChangeEventTriggered();
    $this->assertSame($new_selection_uuid, $selection_uuid);
    // Simply assert that the new values are bigger than the previous ones.
    $this->assertGreaterThan($selection_start_timestamp, $new_selection_start_timestamp);
    $this->assertGreaterThan($selection_end_timestamp, $new_selection_end_timestamp);

    // Change day, where the preferred slot is free.
    $assert_session->elementExists('css', 'button[title="Next day"]', $calendar)->press();
    $this->waitForFetchRequest();
    $this->assertEquals(['Wednesday, 19/11'], $this->getCalendarHeaderCellsText($calendar));
    $events = $this->getCalendarEvents($calendar);
    $this->assertEquals([
      '11:00 - 12:00',
    ], $this->getMultipleElementsText($events));
    $this->assertTrue($events[0]->hasClass('fc-event-draggable'), 'Event is not draggable.');
    $this->assertTrue($events[0]->hasClass('fc-event-resizable'), 'Event is not resizable.');

    // Move the selection earlier in the day.
    $events[0]->dragTo($assert_session->elementExists('css', '.fc-timegrid-slot-lane[data-time="09:00:00"]'));
    [$new_selection_uuid, $new_selection_start_timestamp, $new_selection_end_timestamp] = $this->assertSelectionChangeEventTriggered();

    $maximum_expected_time = \DateTimeImmutable::createFromFormat(\DateTimeImmutable::ATOM, '2025-11-19T10:30:00+00:00');
    [$start_string, $end_string] = explode(' - ', $this->getElementText($events[0]));
    $start_time = $fn_set_day(
      \DateTimeImmutable::createFromFormat('H:i', $start_string, new \DateTimeZone('UTC')),
      $maximum_expected_time,
    );
    $end_time = $fn_set_day(
      \DateTimeImmutable::createFromFormat('H:i', $end_string, new \DateTimeZone('UTC')),
      $maximum_expected_time,
    );

    // Now the event start should be before the expected.
    $this->assertLessThan($maximum_expected_time, $start_time);
    // We check that the slot is still 1 hour.
    $this->assertEquals(3600, $end_time->getTimestamp() - $start_time->getTimestamp());
    $this->assertSame($new_selection_uuid, $selection_uuid);
    $this->assertSame(
      $maximum_expected_time->setTime((int) $start_time->format('H'), (int) $start_time->format('i'))->getTimestamp(),
      $new_selection_start_timestamp,
    );
    $this->assertSame(
      $maximum_expected_time->setTime((int) $end_time->format('H'), (int) $end_time->format('i'))->getTimestamp(),
      $new_selection_end_timestamp,
    );
  }

  /**
   * Asserts that the selection change JS event was triggered.
   *
   * @return array
   *   An array containing, in the following order:
   *   - the last collected UUID.
   *   - the last collected start event date in UNIX timestamp.
   *   - the last collected end event date in UNIX timestamp.
   */
  protected function assertSelectionChangeEventTriggered(): array {
    // Fetch the current page hash.
    $page_hash = $this->getSession()->evaluateScript(<<<JS
(function() {
  return window.performance.timeOrigin
}())
JS);

    static $current_page_hash;
    static $current_page_event_count;
    // Reset counters if the page has changed from last method execution.
    if ($current_page_hash !== $page_hash) {
      $current_page_hash = $page_hash;
      $current_page_event_count = 0;
    }

    $current_page_event_count++;
    $event_triggered = $this->getSession()->wait(5000, <<<JS
(function() {
  return window.periodScheduleSelectionData.invocations === $current_page_event_count;
}())
JS);
    if (!$event_triggered) {
      throw new \RuntimeException('The selection change event was not triggered.');
    }

    return $this->getSession()->evaluateScript(<<<JS
(function(){
  return [
    window.periodScheduleSelectionData.lastUuid,
    window.periodScheduleSelectionData.lastStart,
    window.periodScheduleSelectionData.lastEnd
  ];
})()
JS);
  }

}
