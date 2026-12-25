/** Where module sources come from. Tests use the memory implementation; the CLI uses the disk one. */

import { readFileSync, statSync } from 'node:fs';
import { resolve, sep } from 'node:path';

export interface ModuleFileSystem {
  exists(path: string): boolean;
  read(path: string): string | undefined;
}

/** Files held in memory, keyed by module path ('geometry.vs', 'sub/thing.vs'). */
export function createMemoryFileSystem(files: Readonly<Record<string, string>>): ModuleFileSystem {
  return {
    exists: (path): boolean => Object.hasOwn(files, path),
    read: (path): string | undefined => files[path],
  };
}

/**
 * Files on disk under a root directory. Module paths are relative to the root and a path that
 * escapes it is never read, which is the filesystem half of MODULES.md section 2.
 */
export function createDiskFileSystem(rootDirectory: string): ModuleFileSystem {
  const root = resolve(rootDirectory);
  const resolveWithinRoot = (path: string): string | undefined => {
    const absolute = resolve(root, path);
    if (absolute !== root && !absolute.startsWith(root + sep)) return undefined;
    return absolute;
  };
  return {
    exists: (path): boolean => {
      const absolute = resolveWithinRoot(path);
      if (absolute === undefined) return false;
      try {
        return statSync(absolute).isFile();
      } catch {
        return false;
      }
    },
    read: (path): string | undefined => {
      const absolute = resolveWithinRoot(path);
      if (absolute === undefined) return undefined;
      try {
        return readFileSync(absolute, 'utf8');
      } catch {
        return undefined;
      }
    },
  };
}
