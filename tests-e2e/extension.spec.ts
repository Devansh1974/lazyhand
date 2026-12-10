import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { chromium, expect, test, type BrowserContext } from '@playwright/test';

const EXTENSION_PATH = path.resolve('dist');

function startTestServer(): Promise<{
  url: string;
  close: () => Promise<void>;
}> {
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    if (req.url === '/nested') {
      res.end(`<!doctype html><html><body style="margin:0;overflow:hidden;height:100vh;">
        <main id="nested" style="height:100vh;overflow-y:auto;">
          <div style="height:3500px;background:linear-gradient(#111,#333);">Nested Scrollable Content</div>
        </main>
      </body></html>`);
      return;
    }
    if (req.url === '/short') {
      res.end(
        `<!doctype html><html><body><h1>Short Page</h1></body></html>`
      );
      return;
    }
    res.end(`<!doctype html><html><body style="margin:0;">
      <div style="height:4000px;background:linear-gradient(#1e293b,#0f172a);color:white;padding:24px;">
        <h1>Long Test Article</h1>
      </div>
    </body></html>`);
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      resolve({
        url: `http://127.0.0.1:${port}`,
        close: () => new Promise((r) => server.close(() => r())),
      });
    });
  });
}

async function launchExtensionContext(): Promise<{
  context: BrowserContext;
  extensionId: string;
  userDataDir: string;
}> {
  const userDataDir = fs.mkdtempSync(
    path.join(os.tmpdir(), 'lazyhand-pw-')
  );
  const context = await chromium.launchPersistentContext(userDataDir, {
    channel: 'chromium',
    headless: true,
    args: [
      `--disable-extensions-except=${EXTENSION_PATH}`,
      `--load-extension=${EXTENSION_PATH}`,
    ],
  });

  let [serviceWorker] = context.serviceWorkers();
  if (!serviceWorker) {
    serviceWorker = await context.waitForEvent('serviceworker');
  }
  const extensionId = serviceWorker.url().split('/')[2] ?? '';
  return { context, extensionId, userDataDir };
}

test.describe('LazyHand Extension Integration', () => {
  test('loads extension, connects background/content scripts, scrolls pages, and persists settings', async () => {
    const server = await startTestServer();
    const { context, extensionId, userDataDir } = await launchExtensionContext();

    try {
      expect(extensionId).toBeTruthy();

      // Open Side Panel page in a tab (extension origin)
      const sidePanelPage = await context.newPage();
      const sidePanelErrors: string[] = [];
      sidePanelPage.on('pageerror', (err) => sidePanelErrors.push(err.message));

      await sidePanelPage.goto(
        `chrome-extension://${extensionId}/sidepanel.html`
      );
      await expect(
        sidePanelPage.getByRole('heading', { name: 'LazyHand' })
      ).toBeVisible();

      // Expand Diagnostics and Ping Background Service Worker
      await sidePanelPage
        .getByText('Shortcuts, Diagnostics & Reset')
        .click();
      await sidePanelPage
        .locator('div', { hasText: 'Background Service Worker' })
        .getByRole('button', { name: 'Ping' })
        .first()
        .click();
      await expect(sidePanelPage.getByText('Connected (v0.2.0)')).toBeVisible();

      // Open permissions page and confirm it loads cleanly
      const permPage = await context.newPage();
      await permPage.goto(
        `chrome-extension://${extensionId}/permissions.html`
      );
      await expect(
        permPage.getByRole('heading', { name: 'LazyHand Permissions' })
      ).toBeVisible();
      await permPage.close();

      // Open long article tab and make it the active tab
      const articlePage = await context.newPage();
      await articlePage.goto(`${server.url}/long`);
      await articlePage.bringToFront();

      // Verify scrolling via sidePanelPage messaging -> background -> active tab content script
      await sidePanelPage.evaluate(async () => {
        await chrome.runtime.sendMessage({
          type: 'EXECUTE_ACTION',
          timestamp: Date.now(),
          payload: {
            action: 'SCROLL_DOWN',
            config: { distancePx: 500, speed: 5 },
          },
        });
      });

      await expect
        .poll(() => articlePage.evaluate(() => window.scrollY), {
          timeout: 3000,
        })
        .toBeGreaterThan(300);

      // Scroll to bottom then top
      await sidePanelPage.evaluate(async () => {
        await chrome.runtime.sendMessage({
          type: 'EXECUTE_ACTION',
          timestamp: Date.now(),
          payload: { action: 'SCROLL_BOTTOM', config: { speed: 5 } },
        });
      });
      await expect
        .poll(() => articlePage.evaluate(() => window.scrollY), {
          timeout: 3000,
        })
        .toBeGreaterThan(2000);

      await sidePanelPage.evaluate(async () => {
        await chrome.runtime.sendMessage({
          type: 'EXECUTE_ACTION',
          timestamp: Date.now(),
          payload: { action: 'SCROLL_TOP', config: { speed: 5 } },
        });
      });
      await expect
        .poll(() => articlePage.evaluate(() => window.scrollY), {
          timeout: 3000,
        })
        .toBe(0);

      // Test nested scrollable container
      await articlePage.goto(`${server.url}/nested`);
      await articlePage.bringToFront();
      await sidePanelPage.evaluate(async () => {
        await chrome.runtime.sendMessage({
          type: 'EXECUTE_ACTION',
          timestamp: Date.now(),
          payload: {
            action: 'SCROLL_DOWN',
            config: { distancePx: 400, speed: 5 },
          },
        });
      });
      await expect
        .poll(
          () =>
            articlePage.evaluate(
              () => document.getElementById('nested')?.scrollTop ?? 0
            ),
          { timeout: 3000 }
        )
        .toBeGreaterThan(250);

      // Verify settings persistence across sidepanel reload without auto-starting hardware
      await sidePanelPage.getByRole('button', { name: 'Got it' }).click();
      await sidePanelPage.reload();
      await expect(
        sidePanelPage.getByRole('button', { name: 'Got it' })
      ).toHaveCount(0);
      await expect(sidePanelPage.getByText('IDLE', { exact: true })).toBeVisible();

      expect(sidePanelErrors).toEqual([]);
    } finally {
      await context.close();
      await server.close();
      fs.rmSync(userDataDir, { recursive: true, force: true });
    }
  });
});
