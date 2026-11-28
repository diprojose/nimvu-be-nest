import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { ProductsModule } from './products/products.module';
import { PrismaModule } from './prisma/prisma.module';
import { UsersModule } from './users/users.module';
import { OrdersModule } from './orders/orders.module';
import { AuthModule } from './auth/auth.module';
import { FilesModule } from './files/files.module';
import { AddressesModule } from './addresses/addresses.module';
import { CategoriesModule } from './categories/categories.module';
import { MailModule } from './mail/mail.module';
import { CollectionsModule } from './collections/collections.module';
import { DiscountsModule } from './discounts/discounts.module';
import { ShippingModule } from './shipping/shipping.module';
import { WompiModule } from './wompi/wompi.module';
import { ExpensesModule } from './expenses/expenses.module';
import { UniversesModule } from './universes/universes.module';
import { FilamentColorsModule } from './filament-colors/filament-colors.module';
import { BannersModule } from './banners/banners.module';
import { CommonModule } from './common/common.module';
import { PostSaleModule } from './post-sale/post-sale.module';
import { ReviewsModule } from './reviews/reviews.module';
import { CheckoutLeadsModule } from './checkout-leads/checkout-leads.module';
import { PricingModule } from './pricing/pricing.module';

@Module({
  imports: [
    ProductsModule,
    PrismaModule,
    UsersModule,
    OrdersModule,
    AuthModule,
    FilesModule,
    AddressesModule,
    CategoriesModule,
    MailModule,
    CollectionsModule,
    DiscountsModule,
    ShippingModule,
    WompiModule,
    ExpensesModule,
    UniversesModule,
    FilamentColorsModule,
    BannersModule,
    CommonModule,
    PostSaleModule,
    ReviewsModule,
    CheckoutLeadsModule,
    PricingModule,
  ],
  controllers: [AppController],

  providers: [AppService],
})
export class AppModule {}
