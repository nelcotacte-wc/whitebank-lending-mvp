import { expect, type Locator, type Page } from '@playwright/test';

/** Asserts the page does not scroll horizontally. */
export async function expectNoHorizontalScroll(page: Page): Promise<void> {
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(scrollWidth, 'page scroll width').toBeLessThanOrEqual(clientWidth);
}

/** Asserts every control sits inside the current viewport's width. */
export async function expectEachOnScreen(locators: readonly Locator[]): Promise<void> {
  for (const locator of locators) {
    await expectWithinViewportWidth(locator);
  }
}

/**
 * Asserts a control sits inside the current viewport's width: its box starts at 0 or more and
 * ends at the viewport width or less. Throws when the page has no known viewport.
 */
export async function expectWithinViewportWidth(locator: Locator): Promise<void> {
  const width = locator.page().viewportSize()?.width;
  if (width === undefined) {
    throw new Error('expectWithinViewportWidth needs a page with a viewport size.');
  }
  const box = await locator.boundingBox();
  if (box === null) {
    throw new Error('expectWithinViewportWidth needs a locator that is visible on the page.');
  }
  expect(box.x, 'left edge of the control').toBeGreaterThanOrEqual(0);
  expect(box.x + box.width, 'right edge of the control').toBeLessThanOrEqual(width);
}
