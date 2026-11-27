import { Badge } from '../primitives/badge';

/** Every console screen that a user can open first says the services behind it are simulated. */
export function PrototypeLabel() {
  return <Badge variant="outline" className="self-start">Prototype: services are simulated</Badge>;
}
