// Navigation helpers for the orbital rail and floating drawer.
const drawerOf = (p) => p.locator('aside[aria-label="Workspace modules"]');

async function openDrawer(p) {
  const drawer = drawerOf(p);
  if (!(await drawer.evaluate((e) => e.classList.contains('open')))) {
    const rail = p.getByRole('navigation', { name: 'Workspace categories' });
    if (await rail.isVisible()) await rail.locator('button').first().click();
    else await p.getByRole('navigation', { name: 'Primary', exact: true }).getByRole('button', { name: 'Menu' }).click();
  }
  await drawer.getByRole('button', { name: 'All', exact: true }).last().click();
  return drawer;
}

async function openModule(p, label) {
  await drawerOf(p).waitFor({ state: 'attached', timeout: 30000 });
  const drawer = await openDrawer(p);
  await drawer.locator('nav').getByText(label, { exact: true }).first().click();
  if (label === 'Finance') await passFinanceCheck(p);
}

/** Finance asks for the password again before it opens. */
async function passFinanceCheck(p, password = 'cortexa') {
  const heading = p.getByRole('heading', { name: 'Step-up clearance required' });
  if (!(await heading.waitFor({ timeout: 4000 }).then(() => true, () => false))) return;
  // against the mocked backend, answer the password re-check the way Supabase Auth would
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  await p.route('https://mock.supabase.co/auth/v1/**', (route) => {
    const u = route.request().url();
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { ...cors, 'access-control-allow-methods': '*' } });
    if (!/\/(token|logout)/.test(u)) return route.fallback();
    return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify({ access_token: 'check.jwt.token', refresh_token: 'r', token_type: 'bearer', expires_in: 3600,
      user: { id: '00000000-0000-4000-8000-000000000000', aud: 'authenticated', email: 'check@example.org' } }) });
  });
  await p.getByPlaceholder('Enter your password').fill(password);
  await p.getByRole('button', { name: 'Elevate for 10 minutes' }).click();
  await heading.waitFor({ state: 'detached', timeout: 8000 });
}

/** The labels and counts a person can see in the module list. */
async function modulesText(p) {
  await drawerOf(p).waitFor({ state: 'attached', timeout: 30000 });
  const drawer = await openDrawer(p);
  const text = await drawer.locator('nav').innerText();
  await drawer.getByRole('button', { name: 'Close navigation' }).click();
  return text;
}

module.exports = { openModule, openDrawer, modulesText, passFinanceCheck };
