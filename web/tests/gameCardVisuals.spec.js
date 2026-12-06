const { test, expect } = require('@playwright/test');
const manifest = require('../public/game-assets/manifest.json');
const { seedGame, makeGameState, fixtureHeroes, anySkills } = require('./helpers');

const roundState = () => ({
  ...makeGameState({
    roundNumber: 7,
    heroes: fixtureHeroes.slice(0, 9),
    skills: anySkills(18),
  }),
  round7_interstitial_dismissed: true,
});

const roundInputs = () => ({
  set1: fixtureHeroes.slice(9, 11),
  set2: fixtureHeroes.slice(11, 13),
  set3: fixtureHeroes.slice(13, 15),
});

const portraitRoundState = () => makeGameState({
  roundNumber: 1,
  heroes: fixtureHeroes.slice(0, 4),
  skills: anySkills(8),
});

const portraitRoundInputs = () => ({
  set1: fixtureHeroes.slice(4, 7),
  set2: fixtureHeroes.slice(7, 10),
  set3: fixtureHeroes.slice(10, 13),
});

test.describe('local game-card presentation', () => {
  test('browser decodes every manifest-backed hero and tactic as a complete portrait', async ({ page }) => {
    await page.goto('/');
    const paths = [
      ...Object.values(manifest.heroes),
      ...Object.values(manifest.tactics),
    ].map((entry) => entry.path);
    const decoded = await page.evaluate(
      (sources) => Promise.all(sources.map((src) => new Promise((resolve) => {
        const image = new Image();
        image.onload = () => resolve({
          src,
          width: image.naturalWidth,
          height: image.naturalHeight,
          loaded: true,
        });
        image.onerror = () => resolve({ src, width: 0, height: 0, loaded: false });
        image.src = src;
      }))),
      paths
    );

    expect(decoded.filter((image) => !image.loaded)).toEqual([]);
    expect(decoded.filter((image) => image.height / image.width <= 1.45)).toEqual([]);
  });

  test('shows all three card groups on desktop and mobile with local card artwork', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await seedGame(
      page,
      {
        ...roundState(),
        current_skills: Object.keys(manifest.tactics).slice(0, 18),
      },
      roundInputs()
    );

    const groups = page.getByTestId('analysis-set-card');
    await expect(groups).toHaveCount(3);
    await expect(groups.nth(0)).toBeVisible();
    await expect(groups.nth(1)).toBeVisible();
    await expect(groups.nth(2)).toBeVisible();
    await expect(page.locator('[data-testid^="game-card-hero-"] img').first()).toHaveAttribute('loading', 'lazy');
    const externalCardSources = await groups
      .locator('[data-testid^="game-card-"] img')
      .evaluateAll((images) =>
        images
          .map((image) => image.currentSrc || image.src)
          .filter((source) => new URL(source).origin !== window.location.origin)
      );
    expect(externalCardSources).toEqual([]);

    await page.setViewportSize({ width: 390, height: 844 });
    const warehouseToggle = page.getByRole('button', { name: '展开当前阵容与仓库' });
    await expect(warehouseToggle).toBeVisible();
    await expect(page.getByRole('region', { name: '当前阵容' })).not.toBeVisible();
    await warehouseToggle.click();
    await expect(page.getByRole('region', { name: '当前阵容' })).toBeVisible();
    await page.getByRole('button', { name: '收起当前阵容与仓库' }).click();

    await expect(page.getByTestId('mobile-option-switcher')).toHaveCount(0);
    await expect(groups.nth(0)).toBeVisible();
    await expect(groups.nth(1)).toBeVisible();
    await expect(groups.nth(2)).toBeVisible();
    const groupBoxes = await groups.evaluateAll((cards) =>
      cards.map((card) => card.getBoundingClientRect())
    );
    expect(groupBoxes[1].top).toBeGreaterThanOrEqual(groupBoxes[0].bottom);
    expect(groupBoxes[2].top).toBeGreaterThanOrEqual(groupBoxes[1].bottom);
  });

  test('copies a complete round PNG and offers a mobile preview when image clipboard access is blocked', async ({ page }, testInfo) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          write: async (items) => {
            const blob = await items[0].getType('image/png');
            const bitmap = await createImageBitmap(blob);
            window.__roundShareCopy = {
              type: blob.type,
              size: blob.size,
              width: bitmap.width,
              height: bitmap.height,
            };
            bitmap.close();
          },
        },
      });
    });
    await page.setViewportSize({ width: 1280, height: 900 });
    await seedGame(
      page,
      {
        ...roundState(),
        current_skills: Object.keys(manifest.tactics).slice(0, 18),
      },
      roundInputs()
    );

    const shareButton = page.getByRole('button', { name: '复制给微信好友' });
    await expect(shareButton.locator('[data-testid="ForumOutlinedIcon"]')).toBeVisible();
    await expect(shareButton).toHaveCSS('color', 'rgb(6, 122, 61)');
    await expect(shareButton).toHaveCSS('border-color', 'rgb(6, 122, 61)');
    await expect(shareButton).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await shareButton.hover();
    await expect(shareButton).toHaveCSS('color', 'rgb(4, 107, 53)');
    await expect(shareButton).toHaveCSS('border-color', 'rgb(4, 107, 53)');
    await expect(shareButton).toHaveCSS(
      'background-color',
      'rgba(7, 193, 96, 0.08)'
    );

    await shareButton.click();
    await expect(page.getByText('图片已复制，可粘贴到微信')).toBeVisible({ timeout: 60000 });
    await expect.poll(() => page.evaluate(() => window.__roundShareCopy)).toMatchObject({
      type: 'image/png',
      width: 1200,
    });
    const copied = await page.evaluate(() => window.__roundShareCopy);
    expect(copied.size).toBeGreaterThan(10_000);
    expect(copied.height).toBeGreaterThan(1_000);
    await expect(page.getByRole('dialog', { name: '发送到微信' })).toHaveCount(0);

    await page.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: undefined,
      });
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: '复制给微信好友' }).click();

    const dialog = page.getByRole('dialog', { name: '发送到微信' });
    await expect(dialog).toBeVisible({ timeout: 60000 });
    const preview = dialog.getByRole('img', {
      name: '本轮候选组与当前阵容分享图片预览',
    });
    await expect(preview).toBeVisible();
    await expect.poll(() => preview.evaluate((image) => image.naturalWidth)).toBe(1200);
    const downloadButton = dialog.getByRole('button', { name: '下载图片' });
    await expect(downloadButton).toBeEnabled();
    const downloadPromise = page.waitForEvent('download');
    await downloadButton.click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe('sanmou-round-7.png');
    await download.saveAs(testInfo.outputPath('round-share.png'));
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    ).toBeLessThanOrEqual(1);
  });

  test('starts the clipboard write inside the tap and offers share or download when it is refused', async ({ page }) => {
    await page.addInitScript(() => {
      let tapping = false;
      window.addEventListener(
        'click',
        () => {
          tapping = true;
          setTimeout(() => {
            tapping = false;
          });
        },
        true
      );
      window.__roundShare = { canShareFiles: true, shared: [] };
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          write: (items) => {
            window.__roundShare.writeStartedInsideTap = tapping;
            items[0].getType('image/png').then(() => {
              window.__roundShare.pngReadyInsideTap = tapping;
            });
            return Promise.reject(new DOMException('Write permission denied.', 'NotAllowedError'));
          },
        },
      });
      navigator.canShare = ({ files }) =>
        window.__roundShare.canShareFiles && files.every((file) => file.type === 'image/png');
      navigator.share = async ({ files, title }) => {
        window.__roundShare.shared.push({ title, name: files[0].name, type: files[0].type });
      };
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await seedGame(page, portraitRoundState(), portraitRoundInputs());

    const copy = page.getByRole('button', { name: '复制给微信好友' });
    await copy.click();
    const dialog = page.getByRole('dialog', { name: '发送到微信' });
    await expect(dialog).toBeVisible({ timeout: 60000 });
    await expect.poll(() => page.evaluate(() => window.__roundShare.pngReadyInsideTap)).toBe(false);
    expect(await page.evaluate(() => window.__roundShare.writeStartedInsideTap)).toBe(true);

    await expect(dialog.getByRole('button', { name: '下载图片' })).toBeEnabled();
    await expect(dialog.getByRole('button', { name: '分享图片' })).toBeVisible();
    await dialog.getByRole('button', { name: '分享图片' }).click();
    await expect.poll(() => page.evaluate(() => window.__roundShare.shared)).toEqual([
      { title: '三谋演武第 1 轮', name: 'sanmou-round-1.png', type: 'image/png' },
    ]);

    await dialog.getByRole('button', { name: '关闭' }).click();
    await expect(dialog).toHaveCount(0);
    await page.evaluate(() => {
      window.__roundShare.canShareFiles = false;
    });
    await copy.click();
    await expect(dialog.getByRole('button', { name: '下载图片' })).toBeEnabled({ timeout: 60000 });
    await expect(dialog.getByRole('button', { name: '分享图片' })).toHaveCount(0);
  });

  test('preserves the selected group and offers while a support change finishes rescoring', async ({ page }) => {
    await seedGame(page, roundState(), roundInputs());
    await expect(page.getByTestId('option-score-0')).toBeVisible({ timeout: 60000 });
    await page.getByRole('button', { name: '选择本组' }).first().click();
    const offered = () =>
      page.locator('[data-testid="analysis-set-card"] [data-testid^="game-card-hero-"]').evaluateAll(
        (cards) => cards.map((card) => card.getAttribute('data-testid'))
      );
    const strengths = () => page.getByTestId('option-team-score').allTextContents();
    const offeredBefore = await offered();
    const strengthsBefore = await strengths();
    expect(offeredBefore).toHaveLength(6);

    await page.evaluate(() => {
      const status = { sawRescore: false };
      const scan = () => {
        if (document.body.textContent.includes('分析中')) status.sawRescore = true;
      };
      scan();
      const observer = new MutationObserver(scan);
      observer.observe(document.body, { childList: true, subtree: true, characterData: true });
      window.__supportRescoreStatus = { observer, status };
    });

    await page.getByRole('button', { name: '推荐支援武将' }).click();
    const dialog = page.getByRole('dialog', { name: '推荐支援武将' });
    await expect(dialog.getByText('推荐武将：')).toBeVisible({ timeout: 60000 });
    await dialog.getByRole('button', { name: '设为支援武将' }).click();

    await expect
      .poll(() => page.evaluate(() => window.__supportRescoreStatus.status.sawRescore))
      .toBe(true);
    await expect(page.getByText('分析中')).toHaveCount(0, { timeout: 60000 });
    await expect(page.getByRole('button', { name: '已选' })).toHaveCount(1);
    await expect(page.getByRole('button', { name: '选择本组' })).toHaveCount(2);
    await expect(
      page.getByRole('button', { name: '确认选择并进入下一轮' })
    ).toBeEnabled();
    await page.evaluate(() => window.__supportRescoreStatus.observer.disconnect());

    await expect(
      page.getByRole('region', { name: '当前阵容' }).getByText('★ 支援', { exact: true })
    ).toHaveCount(1);
    expect(await offered()).toEqual(offeredBefore);
    expect(await strengths()).not.toEqual(strengthsBefore);
  });

  test('uses the named local fallback when a card image fails', async ({ page }) => {
    const hero = fixtureHeroes[0];
    const asset = manifest.heroes[hero];
    expect(asset).toBeTruthy();
    await page.route(`**${asset.path}`, route => route.fulfill({ status: 404, body: '' }));
    await seedGame(page, roundState(), roundInputs());

    const card = page.getByTestId(`game-card-hero-${hero}`).first();
    await expect(card).toHaveAttribute('data-card-fallback', 'true');
    await expect(card.getByRole('img')).toHaveAttribute('src', '/game-assets/card-fallback.svg');
    await expect(card).toContainText(hero);
  });

  test('keeps a fallback card name readable beside its removal control', async ({ page }) => {
    const fallbackSkill = '曲辞谄媚';
    const skills = [
      fallbackSkill,
      ...anySkills(8).filter((skill) => skill !== fallbackSkill),
    ].slice(0, 8);

    await page.setViewportSize({ width: 320, height: 844 });
    await seedGame(
      page,
      makeGameState({
        roundNumber: 1,
        heroes: fixtureHeroes.slice(0, 4),
        skills,
      }),
    );
    await page.getByRole('button', { name: '展开当前阵容与仓库' }).click();

    const roster = page.getByRole('region', { name: '当前阵容' });
    await roster.getByRole('button', { name: '编辑队伍' }).click();
    const card = roster.getByTestId(`game-card-tactic-${fallbackSkill}`);
    const identity = card.getByText(fallbackSkill, { exact: true });
    const remove = card.getByRole('button', { name: `移除${fallbackSkill}` });

    await expect(card).toHaveAttribute('data-card-fallback', 'true');
    await expect(identity).toBeVisible();
    await expect(remove).toBeVisible();
    const identityWidth = await identity.evaluate((element) => ({
      client: element.clientWidth,
      scroll: element.scrollWidth,
    }));
    expect(identityWidth.client).toBeGreaterThan(0);
    expect(identityWidth.scroll).toBeLessThanOrEqual(identityWidth.client + 1);

    const [identityBox, removeBox] = await Promise.all([
      identity.boundingBox(),
      remove.boundingBox(),
    ]);
    expect(identityBox).not.toBeNull();
    expect(removeBox).not.toBeNull();
    expect(removeBox.width).toBeGreaterThanOrEqual(44);
    expect(removeBox.height).toBeGreaterThanOrEqual(44);
    expect(removeBox.y + removeBox.height).toBeLessThanOrEqual(identityBox.y + 1);
  });

  test('keeps compact option and roster art as full-frame portrait cards on mobile', async ({ page }) => {
    await page.setViewportSize({ width: 900, height: 844 });
    await seedGame(page, portraitRoundState(), portraitRoundInputs());

    const tabletOverflow = await page.evaluate(() =>
      document.documentElement.scrollWidth - window.innerWidth
    );
    expect(tabletOverflow).toBeLessThanOrEqual(1);

    await page.setViewportSize({ width: 390, height: 844 });

    const optionSection = page.getByRole('region', { name: '本轮三组选项' });
    const optionLists = optionSection.getByTestId('game-card-list');
    await expect(optionLists).toHaveCount(3);

    const firstOptionCards = optionLists.first().locator('[data-testid^="game-card-"]');
    await expect(firstOptionCards).toHaveCount(3);
    for (const card of await firstOptionCards.all()) {
      const box = await card.boundingBox();
      expect(box).toBeTruthy();
      expect(box.height / box.width).toBeGreaterThan(1.45);
      await expect(card.locator('img')).toHaveCSS('object-fit', 'cover');
    }

    const listOverflow = await optionLists.evaluateAll((lists) =>
      lists.map((list) => list.scrollWidth - list.clientWidth)
    );
    expect(listOverflow.every((overflow) => overflow <= 1)).toBe(true);

    await page.getByRole('button', { name: '展开当前阵容与仓库' }).click();
    const roster = page.getByRole('region', { name: '当前阵容' });
    const rosterLists = roster.getByTestId('game-card-list');
    await expect(rosterLists).toHaveCount(2);
    await expect(rosterLists.first()).toHaveAttribute('data-card-layout', 'portrait-grid');

    const rosterCard = rosterLists.first().locator('[data-testid^="game-card-"]').first();
    const rosterBox = await rosterCard.boundingBox();
    expect(rosterBox).toBeTruthy();
    expect(rosterBox.height / rosterBox.width).toBeGreaterThan(1.45);

    const documentOverflow = await page.evaluate(() =>
      document.documentElement.scrollWidth - window.innerWidth
    );
    expect(documentOverflow).toBeLessThanOrEqual(1);
  });
});
