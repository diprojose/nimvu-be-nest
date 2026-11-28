import { Module } from '@nestjs/common';
import { FilamentColorsService } from './filament-colors.service';
import { FilamentColorsController } from './filament-colors.controller';

@Module({
  controllers: [FilamentColorsController],
  providers: [FilamentColorsService],
})
export class FilamentColorsModule {}
