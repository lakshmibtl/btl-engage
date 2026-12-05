<?php

declare(strict_types=1);

namespace Drupal\meeting_api\Contract\Backend;

use Drupal\meeting_api\BackendInterface;

/**
 * Interface for backends that expose a client to access its APIs.
 *
 * The client instance will be configured with the backend settings, e.g.
 * secrets.
 * Implementations of the interface can refine the return type of the method.
 * Implementations MUST return a new instance of the client on each call.
 */
interface BackendWithClientInterface extends BackendInterface {

  /**
   * Returns a new, configured client instance.
   *
   * @return object
   *   The client instance.
   */
  public function getClient(): object;

}
