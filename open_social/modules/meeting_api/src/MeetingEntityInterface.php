<?php

declare(strict_types=1);

namespace Drupal\meeting_api;

use Drupal\Core\Entity\ContentEntityInterface;
use Drupal\Core\Entity\EntityChangedInterface;
use Drupal\user\EntityOwnerInterface;

/**
 * Provides an interface defining a meeting entity.
 */
interface MeetingEntityInterface extends MeetingInterface, ContentEntityInterface, EntityOwnerInterface, EntityChangedInterface {}
