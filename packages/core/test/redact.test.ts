import { FileSystemLocation, Path } from '@serenity-js/core/io';
import {
  ArtifactGenerated,
  InteractionFinished,
  InteractionStarts,
  SceneFinished,
} from '@serenity-js/core/events';
import {
  ActivityDetails,
  Category,
  CorrelationId,
  ExecutionFailedWithError,
  ExecutionSuccessful,
  HTTPRequestResponse,
  JSONData,
  Name,
  ScenarioDetails,
} from '@serenity-js/core/model';
import { describe, expect, it } from 'vitest';

import { createRedactor, REDACTED, redactBankIdentifiers } from '../src/reporting/redact';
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

describe('createRedactor – credentials in free text', () => {
  const redact = createRedactor();
  const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJqYW5lIn0.c2lnbmF0dXJl';

  it('redacts all values of multi-valued sensitive headers', () => {
    expect(redact({ 'set-cookie': ['session=1; HttpOnly', 'csrf=2'] })).toEqual({
      'set-cookie': [REDACTED, REDACTED],
    });
  });

  it('redacts authorization schemes and JSON Web Tokens anywhere', () => {
    expect(redact('request failed: headers { Authorization: "Bearer abc.def-ghi" }')).toBe(
      `request failed: headers { Authorization: "Bearer ${REDACTED}" }`,
    );
    expect(redact(`token in log ${jwt} end`)).toBe(`token in log ${REDACTED} end`);
  });

  it('redacts sensitive parameters in URLs and log lines', () => {
    expect(redact('GET https://api.test/x?access_token=abc123&page=2 failed')).toBe(
      `GET https://api.test/x?access_token=${REDACTED}&page=2 failed`,
    );
    expect(redact('login with password=hunter2 failed')).toBe(`login with password=${REDACTED} failed`);
    expect(redact('a=%E0%A4%A&b=1')).toBe('a=%E0%A4%A&b=1');
  });
});

describe('redactEvent – activities and errors', () => {
  const redact = createRedactor({ values: ['S3cr3t-Value'] });
  const sceneId = new CorrelationId('scene');
  const activityId = new CorrelationId('activity');
  const location = new FileSystemLocation(Path.from('spec/x.spec.ts'), 1, 1);

  it('redacts activity descriptions', () => {
    const event = new InteractionStarts(
      sceneId,
      activityId,
      new ActivityDetails(new Name('Dana adds cookie { value: "S3cr3t-Value" }'), location),
    );
    const redacted = redactEvent(event, redact) as InteractionStarts;
    expect(redacted).toBeInstanceOf(InteractionStarts);
    expect(redacted.details.name.value).toBe(`Dana adds cookie { value: "${REDACTED}" }`);
    expect(redacted.details.location).toBe(location);
  });

  it('redacts error messages and stack traces of failed activities and scenes', () => {
    const error = new TypeError('Request with Authorization: Bearer abc.def failed');
    const event = new InteractionFinished(
      sceneId,
      activityId,
      new ActivityDetails(new Name('Dana calls the API'), location),
      new ExecutionFailedWithError(error),
    );
    const redacted = redactEvent(event, redact) as InteractionFinished;
    const outcome = redacted.outcome as ExecutionFailedWithError;
    expect(outcome).toBeInstanceOf(ExecutionFailedWithError);
    expect(outcome.error).toBeInstanceOf(TypeError);
    expect(outcome.error.message).toBe(`Request with Authorization: Bearer ${REDACTED} failed`);
    expect(outcome.error.stack).not.toContain('abc.def');

    const scene = new SceneFinished(
      sceneId,
      new ScenarioDetails(new Name('scenario'), new Category('c'), location),
      new ExecutionFailedWithError(new Error('password=S3cr3t-Value')),
    );
    const redactedScene = redactEvent(scene, redact) as SceneFinished;
    expect((redactedScene.outcome as ExecutionFailedWithError).error.message).toBe(`password=${REDACTED}`);
  });

  it('keeps activities without sensitive data unchanged', () => {
    const event = new InteractionFinished(
      sceneId,
      activityId,
      new ActivityDetails(new Name('Dana clicks the button'), location),
      new ExecutionSuccessful(),
    );
    expect(redactEvent(event, redact)).toBe(event);
  });
});

describe('bank identifiers', () => {
  it('are kept by default', () => {
    expect(createRedactor()('IBAN DE89 3704 0044 0532 0130 00')).toBe('IBAN DE89 3704 0044 0532 0130 00');
  });

  it('are redacted on request: IBANs and card numbers with valid check digits, labelled BICs', () => {
    const redact = createRedactor({ bankIdentifiers: true });
    expect(redact('IBAN DE89 3704 0044 0532 0130 00, also DE89370400440532013000.')).toBe(
      'IBAN ***, also ***.',
    );
    expect(redact('Visa 4111 1111 1111 1111 / 4111-1111-1111-1111')).toBe('Visa *** / ***');
    expect(redact('BIC: COBADEFFXXX, SWIFT-Code DEUTDEFF')).toBe('BIC: ***, SWIFT-Code ***');
    expect(redactBankIdentifiers('{"iban":"GB82WEST12345698765432"}')).toBe('{"iban":"***"}');
  });

  it('leave look-alikes alone', () => {
    const redact = createRedactor({ bankIdentifiers: true });
    const text = 'DE00 3704 0044 0532 0130 00 · 4111 1111 1111 1112 · ref 1234567890123 · CHECKOUT DEUTDEFF';
    expect(redact(text)).toBe(text);
  });
});
