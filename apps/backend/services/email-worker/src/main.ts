import { NestFactory } from '@nestjs/core';
import { applyCommonAppMiddleware, getPort } from '@socialbook/common';
import { EmailWorkerApiModule } from './email-worker.module';

async function bootstrap() {
  const app = await NestFactory.create(EmailWorkerApiModule);
  applyCommonAppMiddleware(app, {
    title: 'Socialbook E-mail Worker',
    description: 'Opt-in e-mail delivery of notifications',
    path: 'api/docs/email-worker',
  }, 'email-worker');

  await app.listen(getPort(), '0.0.0.0');
}

bootstrap();
