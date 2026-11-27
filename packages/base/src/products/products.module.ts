import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LoanProductGradeRate } from './loan-product-grade-rate.entity';
import { LoanProduct } from './loan-product.entity';

@Module({
  imports: [TypeOrmModule.forFeature([LoanProduct, LoanProductGradeRate])],
  exports: [TypeOrmModule],
})
export class ProductsModule {}
