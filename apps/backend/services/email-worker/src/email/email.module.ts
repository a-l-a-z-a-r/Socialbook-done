import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { KeycloakAdminService } from '@socialbook/common';
import { QueueModule } from '@socialbook/common/queue';
import { EmailDelivery, EmailDeliverySchema } from './email-delivery.schema';
import { EmailPreference, EmailPreferenceSchema } from './email-preference.schema';
import { EmailPreferencesService } from './email-preferences.service';
import { EmailWorker } from './email-worker.service';
import { MailerService } from './mailer.service';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: EmailPreference.name, schema: EmailPreferenceSchema },
      { name: EmailDelivery.name, schema: EmailDeliverySchema },
    ]),
    QueueModule,
  ],
  providers: [EmailPreferencesService, EmailWorker, MailerService, KeycloakAdminService],
  exports: [EmailPreferencesService, EmailWorker, MailerService],
})
export class EmailModule {}
