import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isAccountNotFound, cleanCustomerName, isValidCustomerName } from './authErrors.js';

const apiError = (code, status = 404) => ({ response: { status, data: { code, message: 'x' } } });

test('ACCOUNT_NOT_FOUND from the server is recognised', () => {
  assert.equal(isAccountNotFound(apiError('ACCOUNT_NOT_FOUND')), true);
});

test('other errors are not treated as "not registered"', () => {
  assert.equal(isAccountNotFound(apiError('OTP_INVALID', 401)), false);
  assert.equal(isAccountNotFound(apiError('OTP_RATE_LIMIT', 429)), false);
  assert.equal(isAccountNotFound(apiError('INVALID_PHONE_NUMBER', 400)), false);
});

test('network errors and empty values do not throw', () => {
  assert.equal(isAccountNotFound(new Error('Network Error')), false);
  assert.equal(isAccountNotFound(undefined), false);
  assert.equal(isAccountNotFound(null), false);
  assert.equal(isAccountNotFound({ response: {} }), false);
});

test('customer name is trimmed and spaces collapsed', () => {
  assert.equal(cleanCustomerName('  Meera   Sharma '), 'Meera Sharma');
  assert.equal(cleanCustomerName(undefined), '');
});

test('customer name needs at least 2 real characters', () => {
  assert.equal(isValidCustomerName(''), false);
  assert.equal(isValidCustomerName('   '), false);
  assert.equal(isValidCustomerName('A'), false);
  assert.equal(isValidCustomerName('Al'), true);
  assert.equal(isValidCustomerName(' Meera '), true);
});
