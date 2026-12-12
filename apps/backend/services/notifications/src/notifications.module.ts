import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { DatabaseModule, KeycloakAuthGuard } from '@socialbook/common';
import { QueueModule } from '@socialbook/common/queue';
import { NotificationConsumer } from './notifications/notification-consumer.service';
import { NotificationsModule } from './notifications/notifications.module';
import { NotificationsController } from './notifications.controller';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    DatabaseModule,
    NotificationsModule,
    QueueModule,
  ],
  controllers: [NotificationsController],
  providers: [KeycloakAuthGuard, NotificationConsumer],
})
export class NotificationsApiModule {}
