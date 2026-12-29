export function issuerForEnvironment(env: NodeJS.ProcessEnv = process.env): string | undefined {
  switch (env['NODE_ENV'] ?? 'development') {
    case 'development': return env['RIBOYO_DEV_ADMIN_ISSUER'];
    case 'test': return env['RIBOYO_TEST_ADMIN_ISSUER'];
    case 'production': return env['RIBOYO_ADMIN_ISSUER'];
    default: return undefined;
  }
}
