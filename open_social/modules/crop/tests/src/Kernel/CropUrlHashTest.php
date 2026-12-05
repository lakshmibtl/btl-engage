<?php

namespace Drupal\Tests\crop\Kernel;

use Drupal\crop\CropInterface;
use Drupal\file\FileInterface;
use Drupal\Tests\crop\CropTestTrait;

/**
 * Tests the image url contains hash after modifications.
 *
 * @group crop
 */
class CropUrlHashTest extends CropUnitTestBase {

  use CropTestTrait;

  /**
   * Crop used in test.
   *
   * @var \Drupal\crop\CropInterface
   */
  protected CropInterface $crop;

  /**
   * File to apply effects.
   *
   * @var \Drupal\file\FileInterface
   */
  protected FileInterface $file;

  /**
   * Modules to enable.
   *
   * @var array
   */
  protected static $modules = ['user', 'image', 'crop', 'file', 'system'];

  /**
   * {@inheritdoc}
   */
  protected function setUp(): void {
    parent::setUp();

    // Create image to be cropped.
    $this->file = $this->getTestFile();
    $this->file->save();

    // Create crop.
    $values = [
      'type' => $this->cropType->id(),
      'entity_id' => $this->file->id(),
      'entity_type' => 'file',
      'uri' => $this->file->getFileUri(),
      'x' => '190',
      'y' => '120',
      'width' => '50',
      'height' => '50',
    ];

    /** @var \Drupal\crop\CropInterface $crop */
    $this->crop = $this->cropStorage->create($values);
    $this->crop->save();
  }

  /**
   * Tests image url with crop effect has hash.
   */
  public function testCropUrlHashCrop() {
    $image_style_url = $this->testStyle->buildUrl($this->file->getFileUri());
    $shortened_hash = $this->getShortenedHash($this->crop);
    $this->assertStringContainsString($shortened_hash, $image_style_url, 'The image style URL contains a shortened hash.');
  }

  /**
   * Tests image url with crop, convert effects has hash.
   */
  public function testCropUrlHashCropConvert() {
    // Add effect to convert image to jpeg.
    $effect = [
      'id' => 'image_convert',
      'weight' => 0,
      'data' => [
        'extension' => 'jpeg',
      ],
    ];
    $this->testStyle->addImageEffect($effect);
    $this->testStyle->save();

    $image_style_url = $this->testStyle->buildUrl($this->file->getFileUri());
    $shortened_hash = $this->getShortenedHash($this->crop);
    $this->assertStringContainsString($shortened_hash, $image_style_url, 'The image style URL contains a shortened hash.');
  }

}
