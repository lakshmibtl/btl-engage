# Meeting API scheduler

## Requirements

In order to use this module, you need the [FullCalendar library](https://github.com/fullcalendar/fullcalendar).

You can download and install the library in one of the folders [supported by Drupal](https://www.drupal.org/node/3099614)
using your preferred method.

You can also use [Composer](https://getcomposer.org/) to manage the library as dependency.
Add a repository entry like the following:

```json
"repositories": [
    [... other repositories],
    {
        "type": "package",
        "package": {
            "name": "fullcalendar/fullcalendar",
            "version": "6.1.19",
            "type": "drupal-library",
            "dist": {
                "url": "https://github.com/fullcalendar/fullcalendar/releases/download/v6.1.19/fullcalendar-6.1.19.zip",
                "type": "zip"
            }
        }
    }
],
```

Ensure that `type:drupal-library` is properly configured in the installer-paths section of your composer.json, so that
it's mapped in one of the supported folders indicated above.

Then, require the library normally:

```shell
composer require fullcalendar/fullcalendar
```

## API

### Entities

#### Time constraint (config)

```Drupal\meeting_api_scheduler\Entity\TimeConstraint```

Time constraints are entities used to store information about server limitations that affect time reservation availability.
These entities define specific rules or conditions that determine when a server can or cannot accept new reservations — for example, maintenance windows, operational hours, or temporary restrictions.
They are referenced when calculating busy time slots or enforcing capacity limits.

### Services

#### Time constraint manager

```Drupal\meeting_api_scheduler\Service\TimeConstraintManager```

Provides a method to retrieve busy time slots or existing reservations for a given server based on the configured time constraints.
This allows other components or services to check server availability before creating new reservations or scheduling meetings.

#### Soft reservation manager

```Drupal\meeting_api_scheduler\Service\SoftReservationManager```

Allows you to create, edit, and remove soft reservations on a server.
Soft reservations are used to temporarily allocate server capacity without fully committing to a meeting or session.
E.g., when a meeting is being created, the user can select a time slot and reserve it temporarily while they complete the rest of the form, without having the risk to lose the allocation.

### Time constraints (plugin)

#### Server capacity

```Drupal\meeting_api_scheduler\Plugin\MeetingApiTimeConstraint\ServerCapacity```

Adds support for limiting available time slots based on the server’s user capacity.
The capacity is calculated by comparing the total concurrent users (including both meeting attendees maximum users and soft reservation attendees) against the configured server limit. If the capacity is reached, the time slot will be marked as unavailable.

### Render elements

#### Period schedule

```Drupal\meeting_api_scheduler\Element\PeriodSchedule```

Render element that displays busy time slots in a calendar view.

It uses the configured server time constraints to visualize unavailable periods.

⚠️ *Limitations* ⚠️

Because reserved time slots are highly dynamic, this element has its cache max-age set to 0 to ensure data is always fresh.

Due to Drupal’s [max-age limitations](https://www.drupal.org/docs/drupal-apis/cache-api/cache-max-age#s-limitations-of-max-age), setting a #cache['max-age'] value does not guarantee that anonymous users will see an updated version once the cache expires.

Make sure to implement your own cache invalidation to ensure correct behavior for anonymous users if this element is accessible to them.
