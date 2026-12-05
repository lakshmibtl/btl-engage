# Meeting API BigBlueButton Recordings Example

This module is a reference implementation that demonstrates how to react to the
`RecordingReadyEvent` dispatched by `meeting_api_bbb_recordings` and expose
recording playback links to users.

## What it provides

- A `bbb_example` meeting type with a `field_recording_id` field.
- An **event subscriber** (`RecordingReadyEventSubscriber`) that listens to
  `RecordingReadyEvent` and persists the record ID on the meeting entity.
- A **controller and route** (`/meeting/{meeting}/view-recording`) that calls
  the BigBlueButton API to retrieve the recording, then redirects the user to
  the video playback URL.

## Key concepts

### Reacting to the recording callback

When a BigBlueButton recording becomes available, the parent module dispatches a
`RecordingReadyEvent` containing the meeting ID and record ID. The example
subscriber stores the record ID on the meeting entity. This is lightweight: only
the ID is persisted, not the playback URL itself.

### Lazy playback URL resolution via redirect

The playback URL is **not** fetched at page render time. Instead, a dedicated
route calls the BigBlueButton API and redirects to the video URL only when the
user actually clicks the link.

This design matters for several reasons:

- **Protected recordings** return single-use tokenized URLs that are consumed
  upon visit. If such a URL were rendered directly in the page HTML, it could be
  consumed by crawlers, prefetch mechanisms, or simply wasted on page loads where
  the user never clicks it.
- **Cacheability** — Embedding a single-use URL in the page would force the
  entire page to be uncacheable (`max-age: 0`). By moving the API call to a
  separate redirect route, the page displaying the link remains fully cacheable,
  and only the redirect response itself is marked as uncacheable.
- **Performance** — The BigBlueButton API is called only when the user actually
  wants to watch the recording, not on every page view.

## Not for production

This module is meant as a starting point. Access control, bundle checks, and URL
validation are simplified for illustration purposes. Adapt them to your business
requirements before using this code in a real project.

The example key (`bbb_example_key`) uses the **Configuration** key provider,
which stores the secret in the database. In production, use a more secure
provider such as **Environment Variable** or **File** so that secrets are not
stored in config exports. See the
[Key module documentation](https://www.drupal.org/docs/contributed-modules/key)
for available providers.
