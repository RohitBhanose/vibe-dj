import type { Page } from '@playwright/test';
import { expect } from './harness';

/** Works the app the way he does: real mouse, real keyboard, and nothing but what is on the screen. */
export class Player {
  constructor(readonly page: Page) {}

  control(id: string) { return this.page.locator(`[data-control="${id}"]`).first(); }
  async click(id: string): Promise<void> { await this.control(id).click(); }
  async button(name: string | RegExp): Promise<void> { await this.page.getByRole('button', { name, exact: typeof name === 'string' }).click(); }

  /** Drags the crossfader from where it is to an end, over some steps of the mouse. */
  async crossfade(to: 0 | 1, steps = 25): Promise<void> {
    const track = (await this.control('crossfader').boundingBox())!;
    const cap = (await this.control('crossfader').locator('i').first().boundingBox())!;
    const y = cap.y + cap.height / 2;
    await this.page.mouse.move(cap.x + cap.width / 2, y);
    await this.page.mouse.down();
    await this.page.mouse.move(to === 0 ? track.x - 30 : track.x + track.width + 30, y, { steps });
    await this.page.mouse.up();
  }

  /** The step that is marked as the current one on the card. */
  async step(text: string | RegExp, timeout = 20_000): Promise<void> { await expect(this.page.locator('.steps .now')).toContainText(text, { timeout }); }
  async won(timeout = 20_000): Promise<void> { await expect(this.page.locator('.card.result')).toHaveClass(/won/, { timeout }); }
}
