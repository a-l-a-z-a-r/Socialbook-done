import { NestFactory } from '@nestjs/core';
import { applyCommonAppMiddleware, getPort } from '@socialbook/common';
import { SocialApiModule } from './social.module';

async function bootstrap() {
  const app = await NestFactory.create(SocialApiModule);
  applyCommonAppMiddleware(app, {
    title: 'Socialbook Social API',
    description: 'Friends service',
    path: 'api/docs/social',
  }, 'social');

  await app.listen(getPort(), '0.0.0.0');
}

bootstrap();
