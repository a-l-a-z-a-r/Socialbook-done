import { runHttpCases, startTestApp, startTestIdentity, TestApp, TestIdentity } from '@socialbook/common/testing';
import { KeycloakAdminService, KeycloakRequestError } from '@socialbook/common';
import { KeycloakAuthService } from '../src/auth/keycloak-auth.service';
import { ProfilesService } from '../src/profiles/profiles.service';
import { UsersController } from '../src/users.controller';

describe('Users API over HTTP', () => {
  let identity: TestIdentity;
  let app: TestApp;
  let token: string;
  const saved = { ...process.env };
  const signup = { username: 'reader', password: 'secret-pass', firstName: 'R', lastName: 'D', email: 'r@example.com' };

  beforeAll(async () => {
    identity = await startTestIdentity();
    token = await identity.token();
    app = await startTestApp([UsersController], [
      { provide: KeycloakAdminService, useValue: {
        findUserByUsername: jest.fn().mockResolvedValue(null),
        createUser: jest.fn().mockRejectedValue(new KeycloakRequestError('Failed to create user', 409, 'User exists with same username')),
      } },
      { provide: KeycloakAuthService, useValue: { passwordLoginEnabled: true } },
      { provide: ProfilesService, useValue: {} },
    ], 'users');
  });

  afterAll(async () => {
    await app?.close();
    await identity?.close();
    process.env = saved;
  });

  runHttpCases([
    ['rejects a missing password', 'POST', '/login', 400, false, { username: 'reader' }],
    ['requires an admin role', 'DELETE', '/admin/users/reader', 403, true],
    ['does not return a missing profile', 'GET', '/profile/missing', 404, true],
    ['maps a Keycloak conflict without leaking its body', 'POST', '/signup', 409, false, signup],
  ], () => ({ app, token }));

  it('returns a generic signup conflict message', async () => {
    const response = await app.api('/signup', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(signup),
    });
    expect(await response.json()).toEqual({ error: 'Username or email is already in use' });
  });

  it('reports itself healthy', async () => {
    const response = await app.api('/users/health');
    expect(await response.json()).toMatchObject({ status: 'ok', service: 'users' });
  });
});
