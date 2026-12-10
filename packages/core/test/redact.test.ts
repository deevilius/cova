import { ArtifactGenerated } from '@serenity-js/core/events';
import { CorrelationId, HTTPRequestResponse, JSONData, Name } from '@serenity-js/core/model';
import { describe, expect, it } from 'vitest';

import { createRedactor, REDACTED } from '../src/reporting/redact';
import { redactEvent } from '../src/reporting/RedactingHtmlReporter';

describe('createRedactor', () => {
  const redact = createRedactor({ values: ['S3cr3t-Value', 'abc'], keys: ['kontonummer'] });

  it('redacts sensitive keys, including banking ones', () => {
    expect(
      redact({
        username: 'jane',
        password: 'x',
        passwort: 'y',
        pin: 1234,
        tan: '123456',
        mTan: '1',
        kontonummer: '42',
      }),
    ).toEqual({
      username: 'jane',
      password: REDACTED,
      passwort: REDACTED,
      pin: REDACTED,
      tan: REDACTED,
      mTan: REDACTED,
      kontonummer: REDACTED,
    });
  });

  it('redacts tokens in nested structures', () => {
    expect(redact({ data: [{ access_token: 'eyJ', refreshToken: 'r', clientSecret: 's' }] })).toEqual({
      data: [{ access_token: REDACTED, refreshToken: REDACTED, clientSecret: REDACTED }],
    });
  });

  it('redacts known secret values anywhere, ignoring very short ones', () => {
    expect(redact('url?key=S3cr3t-Value&x=abc')).toBe(`url?key=${REDACTED}&x=abc`);
  });

  it('redacts JSON and form bodies stored as strings', () => {
    expect(redact('{"username":"admin","password":"password123"}')).toBe(
      `{"username":"admin","password":"${REDACTED}"}`,
    );
    expect(redact('grant_type=client_credentials&client_secret=s3&scope=a')).toBe(
      `grant_type=client_credentials&client_secret=${REDACTED}&scope=a`,
    );
  });

  it('redacts sensitive header lines', () => {
    expect(redact('Accept: application/json\nAuthorization: Bearer abc.def\nCookie: token=1')).toBe(
      `Accept: application/json\nAuthorization: ${REDACTED}\nCookie: ${REDACTED}`,
    );
  });
});

describe('redactEvent', () => {
  const redact = createRedactor();

  it('redacts HTTP request/response artifacts', () => {
    const event = new ArtifactGenerated(
      new CorrelationId('scene'),
      new Name('POST /auth'),
      HTTPRequestResponse.fromJSON({
        request: {
          method: 'POST',
          url: 'https://api.test/auth',
          headers: { Authorization: 'Basic YWRtaW46cGFzc3dvcmQ=' },
          data: { username: 'admin', password: 'password123' },
        },
        response: { status: 200, headers: { 'set-cookie': 'session=1' }, data: { token: 'abc' } },
      } as never),
    );

    const redacted = redactEvent(event, redact) as ArtifactGenerated;
    const json = JSON.stringify(redacted.artifact.map((value: unknown) => value));

    expect(redacted).toBeInstanceOf(ArtifactGenerated);
    expect(redacted.artifact).toBeInstanceOf(HTTPRequestResponse);
    expect(json).not.toContain('password123');
    expect(json).not.toContain('YWRtaW46');
    expect(json).not.toContain('"abc"');
    expect(json).toContain('"username":"admin"');
  });

  it('keeps events without sensitive data unchanged', () => {
    const event = new ArtifactGenerated(
      new CorrelationId('scene'),
      new Name('data'),
      JSONData.fromJSON({ id: 1 }),
    );
    expect(redactEvent(event, redact)).toBe(event);
  });
});
