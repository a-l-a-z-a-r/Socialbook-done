import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AppService } from './app.service';
import { CommentNotificationRelay } from './comments/comment-notification-relay.service';
import { CommentsModule } from './comments/comments.module';
import { DatabaseModule, KeycloakAuthGuard } from '@socialbook/common';
import { QueueModule } from '@socialbook/common/queue';
import { ReviewsModule } from './reviews/reviews.module';
import { ReviewsController } from './reviews.controller';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    DatabaseModule,
    ReviewsModule,
    CommentsModule,
    QueueModule,
  ],
  controllers: [ReviewsController],
  providers: [AppService, CommentNotificationRelay, KeycloakAuthGuard],
})
export class ReviewsApiModule {}
