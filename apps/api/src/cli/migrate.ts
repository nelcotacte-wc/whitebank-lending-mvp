import 'reflect-metadata';
import { DatabaseStep, runDatabaseCommand } from './database-commands';

void runDatabaseCommand('migrate', [DatabaseStep.Migrate]);
