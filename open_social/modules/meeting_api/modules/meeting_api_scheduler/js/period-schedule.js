/**
 * @file
 * Behaviors for period schedule elements.
 */

/* global FullCalendar */
((Drupal, once, drupalSettings, FullCalendar, window) => {
  /**
   * The FullCalendar instances.
   *
   * @type {Map}
   */
  Drupal.meetingPeriodScheduleInstances = new Map();

  /**
   * Initialize the behaviors.
   *
   * @type {Drupal~behavior}
   *
   * @prop {Drupal~behaviorAttach} attach
   *   Initialize FullCalendar plugin for each element.
   */
  Drupal.behaviors.meetingPeriodSchedule = {
    attach() {
      const browserLanguage = window.navigator.language;
      let locale = drupalSettings?.path?.currentLanguage ?? browserLanguage;

      // If the browser language subtag is the same as Drupal one, but it also
      // includes a region subtag, use that one to have possibly better
      // formatting support. E.g. in en-US dates are formatted month/day/year,
      // while in en-GB is day/month/year.
      // @todo This is not ideal: a non-English language browser will always
      //   use "en" as locale, using en-US as formatting.
      if (browserLanguage.startsWith(`${locale}-`)) {
        locale = browserLanguage;
      }

      // Context is not passed here because it doesn't work with big_pipe, as we
      // return the element directly.
      once('period-schedule', '.period-schedule[data-instance-uuid]').forEach(
        (element) => {
          const instanceUuid = element.getAttribute('data-instance-uuid');
          const settings = drupalSettings.meetingApiScheduler[instanceUuid];

          const options = {
            initialView: settings.initialView,
            initialDate: settings.initialDate,
            timeZone: settings.timezone,
            scrollTime: settings.scrollTime,
            locale,
            allDaySlot: false,
            dayHeaderFormat: settings.dayHeaderFormat,
            snapDuration: '00:10',
            eventSources: [settings.eventsEndpoint],
          };

          if (!settings.showPrevNextControls) {
            options.headerToolbar = false;
          }

          if (settings.allowSlotDragging ?? false) {
            // Replace the source, passing the desired start and end date as
            // extra parameters.
            options.eventSources = [
              {
                url: settings.eventsEndpoint,
                extraParams: {
                  desiredStart: settings.desiredStart,
                  desiredEnd: settings.desiredEnd,
                },
              },
            ];

            options.eventOverlap = false;
            // Launch a dedicated event whenever a drop or resize event occur.
            options.eventDrop = (info) => {
              const event = new CustomEvent('periodScheduleSelectionChanged', {
                detail: {
                  uuid: instanceUuid,
                  start: info.event.start,
                  end: info.event.end,
                },
              });

              window.document.dispatchEvent(event);
            };
            options.eventResize = options.eventDrop;
          }

          // Allow to alter the options before initializing the calendar.
          const event = new CustomEvent('periodScheduleBeforeInit', {
            detail: {
              uuid: instanceUuid,
              options,
            },
          });
          window.document.dispatchEvent(event);

          const calendar = new FullCalendar.Calendar(
            element,
            event.detail.options,
          );
          calendar.render();

          Drupal.meetingPeriodScheduleInstances.set(instanceUuid, calendar);
        },
      );
    },
  };
})(Drupal, once, drupalSettings, FullCalendar, window);
