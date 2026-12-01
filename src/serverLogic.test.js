import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  canUserSendChat,
  computeDeviceBinding,
  createSessionToken,
  hashPasscode,
  isUserBlocked,
  normalizeUsernameKey,
  parseSessionPayload,
  validateChatMessage,
  validateGameMutation,
  validateUsername,
  verifyEnvPasscode,
  verifyPasscodeHash,
  verifySessionToken,
} from './serverLogic.js';

test('validateUsername enforces length and allowed characters', () => {
  assert.deepEqual(validateUsername('  Ghost_01 '), { valid: true, username: 'Ghost_01' });
  assert.equal(validateUsername('a').valid, false);
  assert.equal(validateUsername('<script>').valid, false);
  assert.equal(validateUsername('x'.repeat(21)).valid, false);
});

test('validateChatMessage enforces non-empty and max 400 chars', () => {
  assert.deepEqual(validateChatMessage('  gg! '), { valid: true, text: 'gg!' });
  assert.equal(validateChatMessage('   ').valid, false);
  assert.equal(validateChatMessage('a'.repeat(401)).valid, false);
});

test('scrypt passcode hashing and constant-time env passcode verification work', () => {
  const record = hashPasscode('tactical-99');
  assert.equal(verifyPasscodeHash('tactical-99', record), true);
  assert.equal(verifyPasscodeHash('wrong-pass', record), false);

  assert.equal(verifyEnvPasscode('secret123', 'secret123'), true);
  assert.equal(verifyEnvPasscode('secret12', 'secret123'), false);
});

test('HMAC session token enforces expiration, device binding, and revocation', () => {
  const secret = crypto.randomBytes(32);
  const deviceA = computeDeviceBinding('device-aaaa-1111', 'Mozilla/5.0 DeviceA');
  const deviceB = computeDeviceBinding('device-bbbb-2222', 'Mozilla/5.0 DeviceB');
  assert.ok(deviceA && deviceB && deviceA !== deviceB);
  assert.equal(computeDeviceBinding('short', 'ua'), null);

  const validToken = createSessionToken(secret, 60_000, deviceA);
  assert.equal(verifySessionToken(validToken, secret, deviceA), true);
  assert.equal(verifySessionToken(validToken, secret, deviceB), false);
  assert.equal(verifySessionToken(validToken, secret, null), false);
  assert.equal(verifySessionToken(validToken, crypto.randomBytes(32), deviceA), false);

  const parsed = parseSessionPayload(validToken);
  const revoked = new Set([parsed?.nonce || '']);
  assert.equal(verifySessionToken(validToken, secret, deviceA, revoked), false);

  const expiredToken = createSessionToken(secret, -1000, deviceA);
  assert.equal(verifySessionToken(expiredToken, secret, deviceA), false);
});

test('validateGameMutation sanitizes iframe URLs and rejects javascript: schemes', () => {
  const bad = validateGameMutation({
    title: 'XSS Game',
    category: 'Arcade',
    iframeInput: '<iframe src="javascript:alert(1)"></iframe>',
  });
  assert.equal(bad.valid, false);

  const good = validateGameMutation({
    title: 'Tactical Pong',
    category: 'Action',
    iframeInput: 'https://games.example.com/pong',
    controls: 'W/S Keys',
    description: 'Fast pong rally',
  });
  assert.equal(good.valid, true);
  if (good.valid) {
    assert.equal(good.entry.title, 'Tactical Pong');
    assert.equal(good.entry.category, 'Action');
    assert.ok(good.entry.iframe.includes('src="https://games.example.com/pong"'));
  }
});

test('chat moderation enforces blocked usernames (case-insensitive) and global chat pause', () => {
  const modState = {
    chatLocked: false,
    blockedUsers: [{ username: 'Spammer_99', key: 'spammer_99', blockedAt: 1000 }],
  };

  assert.equal(normalizeUsernameKey('  Ghost_01 '), 'ghost_01');
  assert.equal(isUserBlocked('spammer_99', modState), true);
  assert.equal(isUserBlocked('Ghost_01', modState), false);

  assert.equal(canUserSendChat({ username: 'Ghost_01', moderationState: modState }).allowed, true);
  assert.equal(canUserSendChat({ username: 'SPAMMER_99', moderationState: modState }).allowed, false);

  const pausedState = { ...modState, chatLocked: true };
  const pausedResult = canUserSendChat({ username: 'Ghost_01', moderationState: pausedState });
  assert.equal(pausedResult.allowed, false);
  assert.match(pausedResult.error || '', /paused/i);
});
