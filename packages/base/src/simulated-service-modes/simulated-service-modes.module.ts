import { type DynamicModule, Module, type ModuleMetadata } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { StaffModule } from '../staff/staff.module';
import { SimulatedServiceModeChange } from './simulated-service-mode-change.entity';
import { SimulatedServiceModeChangesRepository } from './simulated-service-mode-changes.repository';
import { SimulatedServiceModesService } from './simulated-service-modes.service';

type SwitchModule = NonNullable<ModuleMetadata['imports']>[number];

export interface SimulatedServiceModesModuleOptions {
  /** The module that provides and exports SIMULATED_SERVICE_MODE_SWITCH (the simulated services in apps/api). */
  readonly switchModule: SwitchModule;
}

/**
 * The record of simulated service mode changes and the service that reads and changes the modes (AIM-9). The
 * switch itself lives in apps/api, which this package cannot import, so the app passes the module that
 * provides it in, as BookingFlowModule does for the core ports.
 */
@Module({})
export class SimulatedServiceModesModule {
  static register(options: SimulatedServiceModesModuleOptions): DynamicModule {
    return {
      module: SimulatedServiceModesModule,
      imports: [TypeOrmModule.forFeature([SimulatedServiceModeChange]), StaffModule, options.switchModule],
      providers: [SimulatedServiceModeChangesRepository, SimulatedServiceModesService],
      exports: [SimulatedServiceModesService],
    };
  }
}
