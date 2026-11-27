import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Scorecard } from './scorecard.entity';
import { ScorecardsRepository } from './scorecards.repository';

@Module({
  imports: [TypeOrmModule.forFeature([Scorecard])],
  providers: [ScorecardsRepository],
  exports: [TypeOrmModule, ScorecardsRepository],
})
export class ScorecardsModule {}
