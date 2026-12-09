import type { NextFunction, Request, Response } from 'express';
import { describe, expect, it } from 'vitest';

import { guardApi, listensLocally } from '../src/server/guard';

/** Runs the check on a made-up request and says whether it was let through. */
function send(options: { localOnly?: boolean; method?: string; host?: string; origin?: string }): { passed: boolean; status?: number } {
  const headers: Record<string, string | undefined> = { host: options.host ?? 'localhost:5273', origin: options.origin };
  const request = { method: options.method ?? 'GET', get: (name: string) => headers[name.toLowerCase()] } as unknown as Request;

  const outcome: { passed: boolean; status?: number } = { passed: false };
  const response = {
    status(code: number) {
      outcome.status = code;
      return this;
    },
    json() {
      return this;
    },
  } as unknown as Response;
  const next: NextFunction = () => {
    outcome.passed = true;
  };

  guardApi({ localOnly: options.localOnly ?? true })(request, response, next);
  return outcome;
}

describe('guardApi', () => {
  it('lets this app read and change things', () => {
    expect(send({ method: 'GET' }).passed).toBe(true);
    expect(send({ method: 'POST', origin: 'http://localhost:5273' }).passed).toBe(true);
    expect(send({ method: 'DELETE', host: '127.0.0.1:5273', origin: 'http://127.0.0.1:5273' }).passed).toBe(true);
    expect(send({ method: 'PUT', host: '[::1]:5273', origin: 'http://[::1]:5273' }).passed).toBe(true);
  });

  it('lets scripts through, which send no origin', () => {
    expect(send({ method: 'POST' }).passed).toBe(true);
  });

  it('turns away changes that come from a page on another site', () => {
    expect(send({ method: 'POST', origin: 'https://example.com' })).toEqual({ passed: false, status: 403 });
    // Same machine, different port: still a different site.
    expect(send({ method: 'POST', origin: 'http://localhost:3000' })).toEqual({ passed: false, status: 403 });
    // What a sandboxed frame or a local file sends.
    expect(send({ method: 'POST', origin: 'null' })).toEqual({ passed: false, status: 403 });
  });

  it('lets another site read nothing by pointing its own name at this machine', () => {
    expect(send({ method: 'GET', host: 'example.com:5273' })).toEqual({ passed: false, status: 403 });
    expect(send({ method: 'POST', host: 'example.com:5273', origin: 'http://example.com:5273' })).toEqual({ passed: false, status: 403 });
    expect(send({ method: 'GET', host: 'localhost.example.com' })).toEqual({ passed: false, status: 403 });
  });

  it('answers to any name once the app is opened up to other machines', () => {
    expect(send({ localOnly: false, method: 'GET', host: 'blueprints.internal:5273' }).passed).toBe(true);
    expect(send({ localOnly: false, method: 'POST', host: 'blueprints.internal:5273', origin: 'http://blueprints.internal:5273' }).passed).toBe(true);
    // The check on where a change came from still applies.
    expect(send({ localOnly: false, method: 'POST', host: 'blueprints.internal:5273', origin: 'https://example.com' })).toEqual({ passed: false, status: 403 });
  });
});

describe('listensLocally', () => {
  it('is true only for addresses on this machine', () => {
    expect(listensLocally('127.0.0.1')).toBe(true);
    expect(listensLocally('localhost')).toBe(true);
    expect(listensLocally('::1')).toBe(true);
    expect(listensLocally('0.0.0.0')).toBe(false);
    expect(listensLocally('192.168.1.20')).toBe(false);
  });
});
