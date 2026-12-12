import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean } from 'class-validator';

export class EmailPreferenceDto {
  @ApiProperty({ description: 'true = e-mail me my notifications (opt-in)' })
  @IsBoolean()
  enabled!: boolean;
}
