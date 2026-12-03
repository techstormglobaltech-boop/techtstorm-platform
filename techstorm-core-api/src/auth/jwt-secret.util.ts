import { ConfigService } from '@nestjs/config';

export function resolveJwtSecret(config?: ConfigService): string {
  const secret =
    config?.get<string>('JWT_SECRET') ||
    config?.get<string>('AUTH_SECRET') ||
    process.env.JWT_SECRET ||
    process.env.AUTH_SECRET;

  if (secret && secret.trim().length > 0) {
    return secret.trim();
  }

  if (process.env.NODE_ENV === 'production') {
    throw new Error('JWT_SECRET (or AUTH_SECRET) must be configured in production.');
  }

  return 'dev_only_local_jwt_secret_change_me';
}

export function resolveFrontendUrl(config?: ConfigService): string {
  return (
    config?.get<string>('FRONTEND_URL') ||
    config?.get<string>('NEXT_PUBLIC_APP_URL') ||
    process.env.FRONTEND_URL ||
    process.env.NEXT_PUBLIC_APP_URL ||
    'http://localhost:3000'
  ).replace(/\/+$/, '');
}
