import { createHmac, createVerify, generateKeyPairSync } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { appManifest, appToken, type CommentInput, commentMarker, isPublicAddress, isSignedBy, readEvent, renderComment } from '../src/index.ts';

it('signs app tokens that GitHub accepts', () => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs1', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });
  const now = Date.now();
  const [head, body, signature] = appToken({ appId: 42, privateKey }, now).split('.');
  expect(createVerify('RSA-SHA256').update(`${head}.${body}`).verify(publicKey, signature!, 'base64url')).toBe(true);
  const { iss, iat, exp } = JSON.parse(Buffer.from(body!, 'base64url').toString());
  expect(iss).toBe('42');
  expect(iat).toBeLessThan(now / 1000);
  expect(exp - iat).toBeLessThanOrEqual(600);
});

it('accepts only the right signature', () => {
  const body = Buffer.from('{"a":1}');
  const sign = (secret: string) => `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;
  expect(isSignedBy('secret', body, sign('secret'))).toBe(true);
  for (const bad of [null, '', 'sha256=', sign('other'), sign('secret').slice(0, -1)]) expect(isSignedBy('secret', body, bad)).toBe(false);
});

it('reduces events to what changed', () => {
  const repository = { id: 5 };
  expect(readEvent('push', { ref: 'refs/heads/feature/x', repository })).toEqual({ kind: 'branch', repoId: 5, subject: 'feature/x' });
  expect(readEvent('pull_request', { number: 7, repository })).toEqual({ kind: 'pull', repoId: 5, subject: '7' });
  expect(readEvent('installation_repositories', {}).kind).toBe('installation');
  for (const [event, payload] of [
    ['push', { ref: 'refs/tags/v1', repository }],
    ['push', { repository }],
    ['pull_request', { number: '7; drop', repository }],
    ['star', { repository }],
    ['push', null],
  ] as const) {
    expect(readEvent(event, payload).kind).toBe('other');
  }
});

describe('the app description', () => {
  it('knows which addresses GitHub can reach', () => {
    for (const a of ['https://levi.example.com', 'http://203.0.113.9:8080']) expect(isPublicAddress(a), a).toBe(true);
    for (const a of ['http://levi.localhost:8080', 'http://localhost', 'http://127.0.0.1', 'http://192.168.1.5', 'http://10.0.0.1', 'http://172.20.0.1', 'http://server', 'http://[::1]:80']) {
      expect(isPublicAddress(a), a).toBe(false);
    }
  });

  it('never sends events to an address that could belong to someone', () => {
    expect(appManifest('http://levi.localhost:8080', 'Levi').hook_attributes.url).toBe('https://levi.invalid/webhook');
    expect(appManifest('https://levi.example.com', 'Levi').hook_attributes.url).toBe('https://levi.example.com/api/github/webhook');
    expect(appManifest('http://levi.localhost', 'Levi', 'https://tunnel.example.com/x').hook_attributes.url).toBe('https://tunnel.example.com/x');
  });
});

describe('the comment', () => {
  const input: CommentInput = {
    projectId: 'p1',
    slug: 'shop',
    isOpen: true,
    previewUrl: 'https://shop-git-x.test',
    dashboardUrl: 'https://levi.test',
    deployment: { id: 'abc', state: 'ready', commitSha: 'a'.repeat(40) },
  };
  const at = (state: CommentInput['deployment']['state']) => renderComment({ ...input, deployment: { ...input.deployment, state } });

  it('links the preview only when it works', () => {
    expect(at('ready')).toContain('(https://shop-git-x.test)');
    for (const state of ['waiting', 'queued', 'building', 'starting', 'failed', 'canceled'] as const) expect(at(state)).not.toContain('shop-git-x');
  });

  it('asks for approval, and says when the preview is gone', () => {
    expect(at('waiting')).toContain('approve it');
    expect(renderComment({ ...input, isOpen: false })).toContain('was removed');
    expect(at('ready')).toContain(commentMarker('p1'));
  });
});
