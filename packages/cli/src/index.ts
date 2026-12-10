export { main } from './cli';
export { doctor, type DoctorResult } from './commands/doctor';
export { init, type InitOptions } from './commands/init';
export { newEnvironment, registerEnvironment } from './commands/newEnvironment';
export { newSpec } from './commands/newSpec';
export { playwrightInvocation, type RunOptions } from './commands/run';
export { type EnvironmentOptions, type SpecKind, specKinds } from './templates';
