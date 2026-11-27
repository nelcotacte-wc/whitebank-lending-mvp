import { Global, Module } from '@nestjs/common';
import { CLOCK, SystemClock } from './clock';

/** Provides the system clock app-wide; tests override CLOCK. */
@Global()
@Module({
  providers: [{ provide: CLOCK, useClass: SystemClock }],
  exports: [CLOCK],
})
export class ClockModule {}
