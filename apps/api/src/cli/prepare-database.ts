import 'reflect-metadata';
import { DatabaseStep, runDatabaseCommand } from './database-commands';

/** Creates the API's database login, applies pending migrations, then loads the seed. Compose runs this before the API starts. */
void runDatabaseCommand('prepare-database', [DatabaseStep.AppRole, DatabaseStep.Migrate, DatabaseStep.Seed]);
