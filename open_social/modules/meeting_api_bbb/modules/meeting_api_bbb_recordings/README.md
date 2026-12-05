# Meeting API BigBlueButton Recordings

This module allows a website to be notified when a BigBlueButton meeting recording is ready.

When a BigBlueButton meeting is created via the API, and if the recordings are enabled for it, the module will
add a callback that will be invoked by the BigBlueButton server when the recording is ready.

Developers can subscribe to the `\Drupal\meeting_api_bbb_recordings\Event\RecordingReadyEvent` event, which will
contain the meeting ID and record ID.

## Example module

The `meeting_api_bbb_recordings_example` submodule provides a working reference
implementation that shows how to subscribe to the recording event, persist the
record ID, and expose a playback link to users via a redirect route. See its
[README](modules/meeting_api_bbb_recordings_example/README.md) for details.
