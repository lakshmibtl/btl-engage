/**
 * @file
 * Support code for testing the period schedule element.
 */
window.drupalCumulativeFetchCount = 0;
window.drupalActiveFetchCount = 0;
window.periodScheduleSelectionData = {
  invocations: 0,
  lastUuid: null,
  lastStart: null,
  lastEnd: null,
};
(() => {
  const originalFetch = window.fetch;

  window.fetch = async (...args) => {
    window.drupalCumulativeFetchCount += 1;
    window.drupalActiveFetchCount += 1;
    const response = await originalFetch.apply(this, args);
    window.drupalActiveFetchCount -= 1;

    return response;
  };

  document.addEventListener('periodScheduleSelectionChanged', (event) => {
    const selectionData = window.periodScheduleSelectionData;

    selectionData.invocations += 1;
    selectionData.lastUuid = event.detail.uuid;
    selectionData.lastStart = Math.floor(event.detail.start.getTime() / 1000);
    selectionData.lastEnd = Math.floor(event.detail.end.getTime() / 1000);
  });
})();
