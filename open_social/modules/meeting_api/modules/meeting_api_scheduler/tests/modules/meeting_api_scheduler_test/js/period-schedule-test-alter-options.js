/**
 * @file
 * Alters the options of the calendar.
 */
(() => {
  window.periodSchedulePreInitEvents = [];
  let invokedCounts = 0;

  document.addEventListener('periodScheduleBeforeInit', (event) => {
    window.periodSchedulePreInitEvents.push(event.detail);

    // We alter the second calendar in the page, showing the initial day and
    // the next 6 days instead of a day view.
    if (invokedCounts === 1) {
      event.detail.options = {
        ...event.detail.options,
        initialView: 'customWeek',
        views: {
          customWeek: {
            type: 'timeGrid',
            duration: { days: 7 },
            dateAlignment: 'day',
          },
        },
      };
    }

    invokedCounts += 1;
  });
})();
