/** Runtime failure carriers. Neither ever exposes a host object to a VScript program. */

import type { Value } from './values.js';

export interface RuntimeLocation {
  readonly line: number;
  readonly column: number;
  readonly offset: number;
}

/** A fault: the program cannot continue and the error is not catchable in VScript. */
export class RuntimeFault extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly location: RuntimeLocation | undefined = undefined,
  ) {
    super(message);
    this.name = 'RuntimeFault';
  }
}

/** A VScript `throw`: catchable by an enclosing try block. */
export class VmThrow extends Error {
  constructor(
    readonly value: Value,
    readonly location: RuntimeLocation | undefined = undefined,
  ) {
    super('VScript error thrown');
    this.name = 'VmThrow';
  }
}
