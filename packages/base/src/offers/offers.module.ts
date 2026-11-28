import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { OfferAcceptance } from './offer-acceptance.entity';
import { OfferAcceptancesRepository } from './offer-acceptances.repository';
import { Offer } from './offer.entity';
import { OffersRepository } from './offers.repository';

@Module({
  imports: [TypeOrmModule.forFeature([Offer, OfferAcceptance])],
  providers: [OffersRepository, OfferAcceptancesRepository],
  exports: [TypeOrmModule, OffersRepository, OfferAcceptancesRepository],
})
export class OffersModule {}
