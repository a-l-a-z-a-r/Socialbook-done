import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { EmailPreference, EmailPreferenceDocument } from './email-preference.schema';

@Injectable()
export class EmailPreferencesService {
  constructor(
    @InjectModel(EmailPreference.name) private readonly preferences: Model<EmailPreferenceDocument>,
  ) {}

  async isEnabled(user: string) {
    const preference = await this.preferences.findOne({ user }).select('enabled').lean().exec();
    return preference?.enabled === true;
  }

  async get(user: string) {
    const preference = await this.preferences.findOne({ user }).lean().exec();
    return { enabled: preference?.enabled === true, updatedAt: preference?.updated_at ?? null };
  }

  async set(user: string, enabled: boolean) {
    const preference = await this.preferences
      .findOneAndUpdate({ user }, { $set: { enabled } }, { upsert: true, new: true })
      .lean()
      .exec();
    return { enabled: preference!.enabled, updatedAt: preference!.updated_at ?? null };
  }
}
