// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

// With the Legacy Proxy's cookie sessions the webmail server can't tell who is
// signed in. Marking its policy as "public part only" made the browser wait for
// a fuller one that never came, and remote pictures stayed blocked.

vi.mock('@/lib/auth/instance-details', () => ({
  canSeeInstanceDetails: async () => false,
  signedInIdentity: async () => null,
}));

const state = vi.hoisted(() => ({ cookieAuth: false, scopes: [] as unknown[] }));
vi.mock('@/lib/admin/config-manager', () => ({
  configManager: {
    ensureLoaded: async () => {},
    get: (key: string, fallback: unknown) => (key === 'legacyProxyCookieAuth' ? state.cookieAuth : fallback),
    getPolicy() { return this.getPolicyWithVersion().policy; },
    getPolicyWithVersion: () => ({
      policy: {
        restrictions: { externalContentPolicy: { locked: true, value: 'block' } },
        features: {},
        defaults: {},
        themePolicy: {},
        approvedPlugins: ['quick-notes'],
        scopes: state.scopes,
      },
      version: 'v1',
    }),
  },
}));
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() } }));
vi.mock('@/lib/admin/session', () => ({ requireAdminAuth: vi.fn(), getClientIP: () => '0.0.0.0' }));
vi.mock('@/lib/admin/audit', () => ({ auditLog: vi.fn() }));

import { GET } from '@/app/api/admin/policy/route';
import { POLICY_SCOPE_HEADER } from '@/lib/admin/types';

const read = async () => {
  const response = await GET(new NextRequest('https://mail.example/api/admin/policy'));
  return { scope: response.headers.get(POLICY_SCOPE_HEADER), body: await response.json() };
};

beforeEach(() => {
  state.cookieAuth = false;
  state.scopes = [];
});

describe('the policy for a visitor the server does not know', () => {
  it('is marked as the public part without cookie sessions', async () => {
    expect((await read()).scope).toBe('public');
  });

  it('is not marked as partial with the proxy\'s cookie sessions, and hands out nothing more', async () => {
    state.cookieAuth = true;
    const { scope, body } = await read();
    expect(scope).toBeNull();
    expect(body.approvedPlugins).toEqual([]);
    expect(body.restrictions.externalContentPolicy).toEqual({ locked: true, value: 'block' });
  });

  it('stays marked as partial when there are scopes it leaves out', async () => {
    state.cookieAuth = true;
    state.scopes = [{ id: 'sales' }];
    const { scope, body } = await read();
    expect(scope).toBe('public');
    expect(body.scopes).toEqual([]);
  });
});
