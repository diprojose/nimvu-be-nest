import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { RevalidationService } from '../common/revalidation.service';
import { CreateFilamentColorDto } from './dto/create-filament-color.dto';
import { UpdateFilamentColorDto } from './dto/update-filament-color.dto';

const REVALIDATION_TAGS = ['filament-colors'];

@Injectable()
export class FilamentColorsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly revalidation: RevalidationService,
  ) {}

  async create(dto: CreateFilamentColorDto) {
    const created = await this.save(() =>
      this.prisma.filamentColor.create({
        data: { ...dto, hex: dto.hex.toUpperCase() },
      }),
    );
    void this.revalidation.revalidate(REVALIDATION_TAGS);
    return created;
  }

  findAll(activeOnly = false) {
    return this.prisma.filamentColor.findMany({
      where: activeOnly ? { isActive: true } : undefined,
      orderBy: [{ order: 'asc' }, { name: 'asc' }],
    });
  }

  async update(id: string, dto: UpdateFilamentColorDto) {
    await this.ensureExists(id);
    const updated = await this.save(() =>
      this.prisma.filamentColor.update({
        where: { id },
        data: { ...dto, hex: dto.hex?.toUpperCase() },
      }),
    );
    void this.revalidation.revalidate(REVALIDATION_TAGS);
    return updated;
  }

  /**
   * Borrar no rompe pedidos viejos: cada item guarda su propia copia del
   * nombre y el hex (OrderItem.customColors).
   */
  async remove(id: string) {
    await this.ensureExists(id);
    const deleted = await this.prisma.filamentColor.delete({ where: { id } });
    void this.revalidation.revalidate(REVALIDATION_TAGS);
    return deleted;
  }

  private async ensureExists(id: string) {
    const found = await this.prisma.filamentColor.findUnique({ where: { id } });
    if (!found) throw new NotFoundException('Color no encontrado');
  }

  /** Traduce el nombre repetido a un mensaje que el admin entienda. */
  private async save<T>(op: () => Promise<T>): Promise<T> {
    try {
      return await op();
    } catch (e) {
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        e.code === 'P2002'
      ) {
        throw new ConflictException('Ya existe un color con ese nombre');
      }
      throw e;
    }
  }
}
