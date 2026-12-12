import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { DatabaseModule, KeycloakAuthGuard } from '@socialbook/common';
import { EmailModule } from './email/email.module';
import { EmailWorkerController } from './email-worker.controller';

@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true }), DatabaseModule, EmailModule],
  controllers: [EmailWorkerController],
  providers: [KeycloakAuthGuard],
})
export class EmailWorkerApiModule {}
