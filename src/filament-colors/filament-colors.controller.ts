import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { AdminOnly } from '../auth/admin-only.decorator';
import { FilamentColorsService } from './filament-colors.service';
import { CreateFilamentColorDto } from './dto/create-filament-color.dto';
import { UpdateFilamentColorDto } from './dto/update-filament-color.dto';

@Controller('filament-colors')
export class FilamentColorsController {
  constructor(private readonly service: FilamentColorsService) {}

  @Post()
  @AdminOnly()
  create(@Body() dto: CreateFilamentColorDto) {
    return this.service.create(dto);
  }

  /** Publico: la tienda lo pide con activeOnly=true para el personalizador. */
  @Get()
  findAll(@Query('activeOnly') activeOnly?: string) {
    return this.service.findAll(activeOnly === 'true');
  }

  @Patch(':id')
  @AdminOnly()
  update(@Param('id') id: string, @Body() dto: UpdateFilamentColorDto) {
    return this.service.update(id, dto);
  }

  @Delete(':id')
  @AdminOnly()
  remove(@Param('id') id: string) {
    return this.service.remove(id);
  }
}
