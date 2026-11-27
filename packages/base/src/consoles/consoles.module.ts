import { Module } from '@nestjs/common';
import { ConsoleHomeService } from './console-home.service';

@Module({
  providers: [ConsoleHomeService],
  exports: [ConsoleHomeService],
})
export class ConsolesModule {}
