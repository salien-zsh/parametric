// The Fusion-style drawing commands each need their own glyph; a missing key
// renders an empty button, which is easy to miss until someone opens the tab.

import { describe, expect, test } from 'vitest';
import { hasIcon } from '../src/ui/icons';

const DRAWING_ICONS = [
  'drawingBaseView',
  'drawingStandardViews',
  'drawingProjectedView',
  'drawingSectionView',
  'drawingDetailView',
  'drawingAuxiliaryView',
  'drawingBreakView',
  'drawingText',
  'drawingLeaderText',
  'drawingRevisionCloud',
  'drawingWeld',
  'drawingDatum',
  'drawingFeatureFrame',
  'drawingSurfaceFinish',
  'drawingCenterMark',
  'drawingDiameter',
  'drawingRadius',
  'drawingHorizontalDimension',
  'drawingVerticalDimension',
  'drawingChainDimension',
  'drawingBaselineDimension',
  'drawingTidy',
  'drawingPartsList',
  'drawingTitleBlock',
];

describe('Fusion drawing icons', () => {
  test('every drawing command has its own registered glyph', () => {
    for (const name of DRAWING_ICONS) expect(hasIcon(name), name).toBe(true);
  });
});
