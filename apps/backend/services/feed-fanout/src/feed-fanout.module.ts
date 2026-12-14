import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { DatabaseModule, KeycloakAuthGuard } from '@socialbook/common';
import { FeedModule } from './feed/feed.module';
import { FeedFanoutController } from './feed-fanout.controller';

@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true }), DatabaseModule, FeedModule],
  controllers: [FeedFanoutController],
  providers: [KeycloakAuthGuard],
})
export class FeedFanoutApiModule {}
