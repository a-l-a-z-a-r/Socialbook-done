import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { DatabaseModule, KeycloakAuthGuard } from '@socialbook/common';
import { ModerationModule } from './moderation/moderation.module';
import { ModerationWorkerController } from './moderation-worker.controller';

@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true }), DatabaseModule, ModerationModule],
  controllers: [ModerationWorkerController],
  providers: [KeycloakAuthGuard],
})
export class ModerationWorkerApiModule {}
