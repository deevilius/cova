import { defineEnvironment, secret } from '@comdirect-qa/voight-core';

export default defineEnvironment({
  name: 'local',
  baseUrl: 'https://www.saucedemo.com',
  credentials: {
    admin: { username: 'admin', password: secret('LOCAL_ADMIN_PASSWORD', { optional: true }) },
  },
  timeouts: { test: 60_000, expect: 5_000 },
  // excludeTags: ['@destructive'],
  // accessibility: { standard: 'wcag21aa', minImpact: 'serious' },
});
