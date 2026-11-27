import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LoanProductGradeRate } from './loan-product-grade-rate.entity';
import { LoanProduct } from './loan-product.entity';
import { ProductsRepository } from './products.repository';

@Module({
  imports: [TypeOrmModule.forFeature([LoanProduct, LoanProductGradeRate])],
  providers: [ProductsRepository],
  exports: [TypeOrmModule, ProductsRepository],
})
export class ProductsModule {}
