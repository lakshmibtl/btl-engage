<?php

declare(strict_types=1);

namespace Drupal\Tests\meeting_api_scheduler\Traits;

use Behat\Mink\Element\NodeElement;

/**
 * Contains methods to interact with the period schedule calendar.
 */
trait PeriodScheduleCalendarTrait {

  /**
   * Waits for the calendar inside the period schedule to be initialized.
   *
   * @param bool $has_header
   *   Whether if the table should have a header. Defaults to false.
   *
   * @return \Behat\Mink\Element\NodeElement
   *   The element wrapper.
   */
  protected function assertCalendarInitialized(bool $has_header = FALSE): NodeElement {
    $this->waitForFetchRequest();
    $assert_session = $this->assertSession();
    $element = $assert_session->waitForElement('css', '.period-schedule.fc[data-once="period-schedule"]');
    $this->assertNotNull($element);
    // Run some assertions to check that some elements are always hidden.
    $assert_session->elementNotExists('css', '.fc-daygrid-day', $element);
    $method = $has_header ? 'elementExists' : 'elementNotExists';
    $assert_session->{$method}('css', '.fc-header-toolbar', $element);

    return $element;
  }

  /**
   * Returns all the calendar event elements.
   *
   * @param \Behat\Mink\Element\NodeElement $element
   *   The calendar wrapper element.
   *
   * @return \Behat\Mink\Element\NodeElement[]
   *   A list of event elements.
   */
  protected function getCalendarEvents(NodeElement $element): array {
    return $element->findAll('css', '.fc-event');
  }

  /**
   * Returns all events for a calendar using a week view, grouped by date.
   *
   * @param \Behat\Mink\Element\NodeElement $element
   *   The calendar wrapper element.
   *
   * @return \Behat\Mink\Element\NodeElement[][]
   *   A list of event elements, grouped by date.
   */
  protected function getCalendarWeekEvents(NodeElement $element): array {
    $day_cells = $element->findAll('css', 'td.fc-day.fc-timegrid-col');
    $this->assertCount(7, $day_cells);

    $events_by_day = [];
    foreach ($day_cells as $cell) {
      $events_by_day[$cell->getAttribute('data-date')] = $this->getCalendarEvents($cell);
    }

    return array_filter($events_by_day);
  }

  /**
   * Waits for window.fetch() requests to be completed.
   *
   * Most of this code is adapted from
   * \Drupal\FunctionalJavascriptTests\JSWebAssert::assertExpectedAjaxRequest().
   *
   * @param int $count
   *   The expected amount of fetch requests. Must be a positive, non-zero
   *   number.
   */
  protected function waitForFetchRequest(int $count = 1): void {
    if ($count < 1) {
      throw new \InvalidArgumentException('The number of fetch request expected must be greater than 0.');
    }

    usleep(5000);

    // Fetch the current page hash.
    $page_hash = $this->getSession()->evaluateScript(<<<JS
(function() {
  return window.performance.timeOrigin
}())
JS);

    static $current_page_hash;
    static $current_page_fetch_count;
    // Reset counters if the page has changed from last method execution.
    if ($current_page_hash !== $page_hash) {
      $current_page_hash = $page_hash;
      $current_page_fetch_count = 0;
    }

    // Wait until at least one fetch request is executed, and no fetch requests
    // are in progress.
    $fetch_completed = $this->getSession()->wait(5000, <<<JS
(function() {
  return window.drupalActiveFetchCount === 0 && window.drupalCumulativeFetchCount > $current_page_fetch_count;
}())
JS);

    if (!$fetch_completed) {
      throw new \RuntimeException('No fetch request detected, executed or completed.');
    }

    [$cumulative_fetch_count, $real_fetch_count, $page_hash] = $this->getSession()->evaluateScript(<<<JS
(function(){
  return [
    window.drupalCumulativeFetchCount,
    window.performance
      .getEntries()
      .filter(entry => entry.initiatorType === 'fetch')
      .length,
    window.performance.timeOrigin
  ];
})()
JS);

    if ($current_page_hash !== $page_hash) {
      throw new \RuntimeException('The page was refreshed during the wait.');
    }

    if ($real_fetch_count !== $cumulative_fetch_count) {
      throw new \RuntimeException(sprintf('%d fetch requests were made at browser level, but only %d detected.', $real_fetch_count, $cumulative_fetch_count));
    }

    $expected_count = $current_page_fetch_count + $count;
    $this->assertSame($expected_count, $cumulative_fetch_count, 'The number of expected fetch requests does not match the actual number of requests executed.');

    // Update the count for this page.
    $current_page_fetch_count = $expected_count;
  }

  /**
   * Helper method to return the trimmed text value of an element.
   *
   * @param \Behat\Mink\Element\NodeElement $element
   *   The element.
   *
   * @return string
   *   The trimmed text.
   */
  protected function getElementText(NodeElement $element): string {
    return trim($element->getText());
  }

  /**
   * Helper method to return the trimmed text value of a series of elements.
   *
   * @param \Behat\Mink\Element\NodeElement[] $elements
   *   The elements.
   *
   * @return string[]
   *   The text of each element.
   */
  protected function getMultipleElementsText(array $elements): array {
    return array_map([$this, 'getElementText'], $elements);
  }

  /**
   * Helper method to return the trimmed text value of all header cells.
   *
   * @param \Behat\Mink\Element\NodeElement $calendar
   *   The calendar element.
   *
   * @return string[]
   *   The trimmed text for each header cell.
   */
  protected function getCalendarHeaderCellsText(NodeElement $calendar): array {
    return $this->getMultipleElementsText(
      $calendar->findAll('css', 'table.fc-scrollgrid > thead th[role="columnheader"]'),
    );
  }

}
