<?php

declare(strict_types=1);

namespace Drupal\Tests\meeting_api_scheduler\FunctionalJavascript;

use Behat\Mink\Element\NodeElement;
use Drupal\FunctionalJavascriptTests\WebDriverTestBase;
use Drupal\meeting_api\Entity\Server;
use Drupal\Tests\meeting_api_scheduler\Traits\PeriodScheduleCalendarTrait;

/**
 * Tests the period schedule element JavaScript events.
 *
 * @group meeting_api_scheduler
 */
class PeriodScheduleElementJsEventTest extends WebDriverTestBase {

  use PeriodScheduleCalendarTrait;

  /**
   * {@inheritdoc}
   */
  protected $defaultTheme = 'stark';

  /**
   * {@inheritdoc}
   */
  protected static $modules = [
    'meeting_api_scheduler_test',
    'meeting_api_test',
  ];

  /**
   * Tests the pre-init event.
   */
  public function testPreInitEvent(): void {
    Server::create([
      'id' => 'foo_server',
      'label' => 'Foo server',
      'backend' => 'foo',
    ])->save();

    $this->drupalLogin($this->createUser([
      'view any meeting_api server schedule',
    ]));
    $this->drupalGet('/period-schedule/alter-options');

    $this->waitForFetchRequest(3);
    $pre_init_events = $this->getSession()->evaluateScript(<<<JS
(function() {
  return window.periodSchedulePreInitEvents
}())
JS);

    $this->assertCount(3, $pre_init_events);

    // The UUIDs of the instances in the page should be processed in order.
    $instance_uuids = array_map(
      static fn (NodeElement $element): string => $element->getAttribute('data-instance-uuid'),
      $this->getSession()->getPage()->findAll('css', '.period-schedule.fc[data-once="period-schedule"]'),
    );
    $this->assertSame($instance_uuids[0], $pre_init_events[0]['uuid']);
    $this->assertSame($instance_uuids[1], $pre_init_events[1]['uuid']);
    $this->assertSame($instance_uuids[2], $pre_init_events[2]['uuid']);
    // We do a sanity check on the options: the initial day value for these two
    // instances are different.
    $this->assertSame('2026-02-06', $pre_init_events[0]['options']['initialDate']);
    $this->assertSame('2026-02-12', $pre_init_events[1]['options']['initialDate']);
    $this->assertSame('2026-01-15', $pre_init_events[2]['options']['initialDate']);
    // Other options are the same.
    $this->assertSame('00:10', $pre_init_events[0]['options']['snapDuration']);
    $this->assertSame('00:10', $pre_init_events[1]['options']['snapDuration']);
    $this->assertSame('00:10', $pre_init_events[2]['options']['snapDuration']);

    $calendars = $this->getSession()->getPage()->findAll('css', '.period-schedule.fc[data-once="period-schedule"]');
    $this->assertCount(3, $calendars);
    // The first and third calendar show a classic one-day view.
    $this->assertSame(['Friday, 2/6'], $this->getCalendarHeaderCellsText($calendars[0]));
    $this->assertSame(['Thursday, 1/15'], $this->getCalendarHeaderCellsText($calendars[2]));
    // The second calendar had its options altered. It shows the initial day,
    // a Thursday, as first of the seven days shown.
    $this->assertSame([
      'Thursday, 2/12',
      'Friday, 2/13',
      'Saturday, 2/14',
      'Sunday, 2/15',
      'Monday, 2/16',
      'Tuesday, 2/17',
      'Wednesday, 2/18',
    ], $this->getCalendarHeaderCellsText($calendars[1]));
  }

}
