import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { KeycloakAuthGuard } from '../../auth/keycloak.guard';
import { DatabaseModule } from '../../database/database.module';
import { EmailModule } from '../../email/email.module';
import { EmailWorkerController } from './email-worker.controller';

@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true }), DatabaseModule, EmailModule],
  controllers: [EmailWorkerController],
  providers: [KeycloakAuthGuard],
})
export class EmailWorkerApiModule {}
