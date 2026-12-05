import assert from 'node:assert/strict';
import { test } from 'node:test';
import { qrcode } from '../eventsFrontend-ui/js/qr.js';

test('vendored QR encoder builds a scannable matrix from a ticket code', () => {
  const encoder = qrcode(0, 'M');
  encoder.addData('signed-ticket-code-1234567890');
  encoder.make();

  const moduleCount = encoder.getModuleCount();
  assert.ok(moduleCount >= 21);
  assert.equal(typeof encoder.isDark(0, 0), 'boolean');

  let darkModules = 0;
  for (let row = 0; row < moduleCount; row += 1) {
    for (let column = 0; column < moduleCount; column += 1) {
      if (encoder.isDark(row, column)) darkModules += 1;
    }
  }
  assert.ok(darkModules > 0);
});
