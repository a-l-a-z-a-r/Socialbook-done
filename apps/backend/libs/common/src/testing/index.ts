import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';

export type TestIdentity = {
  /** Access token for "reader" with the given realm roles. */
  token: (roles?: string[]) => Promise<string>;
  /** An ID token, which the APIs must refuse as a bearer token. */
  idToken: () => Promise<string>;
  close: () => Promise<void>;
};

/**
 * A stand-in Keycloak for HTTP tests: serves a JWKS on a random port, points
 * KEYCLOAK_URL/REALM/AUDIENCE at it, and signs tokens the guards accept.
 */
export async function startTestIdentity(): Promise<TestIdentity> {
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const key = { ...(await exportJWK(publicKey)), kid: 'sample', alg: 'RS256', use: 'sig' };
  const server: Server = createServer((_req, res) => {
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ keys: [key] }));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const issuerRoot = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
  process.env.KEYCLOAK_URL = issuerRoot;
  process.env.KEYCLOAK_REALM = 'socialbook';
  process.env.KEYCLOAK_AUDIENCE = 'socialbook';
  process.env.INTERNAL_API_KEY = 'test-internal-key';

  const sign = (claims: Record<string, unknown>) =>
    new SignJWT(claims)
      .setProtectedHeader({ alg: 'RS256', kid: 'sample' })
      .setIssuer(issuerRoot + '/realms/socialbook')
      .setAudience('socialbook')
      .setExpirationTime('5m')
      .sign(privateKey);

  return {
    token: (roles = ['reader']) => sign({ typ: 'Bearer', preferred_username: 'reader', realm_access: { roles } }),
    idToken: () => sign({ typ: 'ID', preferred_username: 'reader' }),
    close: async () => {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

export type TestApp = {
  base: string;
  close: () => Promise<void>;
  /** fetch() against the app's /api prefix. */
  api: (path: string, init?: RequestInit) => Promise<Response>;
};

/**
 * Boots the given controllers with mocked providers and the same middleware a
 * real service uses (validation, CORS, metrics), on a random local port.
 */
export async function startTestApp(
  controllers: any[],
  providers: any[],
  serviceName = 'test',
): Promise<TestApp> {
  // Loaded lazily so production code never needs @nestjs/testing.
  const { Test } = require('@nestjs/testing') as typeof import('@nestjs/testing');
  const { applyCommonAppMiddleware } = require('../bootstrap/app-bootstrap') as typeof import('../bootstrap/app-bootstrap');
  const moduleRef = await Test.createTestingModule({ controllers, providers }).compile();
  const app = moduleRef.createNestApplication({ logger: false });
  applyCommonAppMiddleware(app, { title: 'Test API', description: 'HTTP tests', path: 'docs' }, serviceName);
  await app.listen(0, '127.0.0.1');
  const base = await app.getUrl();
  return {
    base,
    close: () => app.close(),
    api: (path, init) => fetch(base + '/api' + path, init),
  };
}

/** A request case: [title, method, path, expected status, send a token?, JSON body?] */
export type HttpCase = [string, string, string, number, boolean, unknown?];

export function runHttpCases(cases: HttpCase[], ctx: () => { app: TestApp; token: string }) {
  const scenarios = cases.map(([title, method, path, status, authenticated, body]) =>
    ({ title, method, path, status, authenticated, body }));
  it.each(scenarios)('$title', async ({ method, path, status, authenticated, body }) => {
    const headers: Record<string, string> = {};
    if (authenticated) headers.authorization = 'Bearer ' + ctx().token;
    if (body !== undefined) headers['content-type'] = 'application/json';
    const response = await ctx().app.api(path, { method, headers, body: JSON.stringify(body) });
    expect(response.status).toBe(status);
    await response.arrayBuffer();
  });
}
