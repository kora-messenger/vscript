/** Where module sources come from. Tests use the memory implementation; the CLI uses the disk one. */

import { existsSync, readFileSync, statSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface ModuleFileSystem {
  exists(path: string): boolean;
  read(path: string): string | undefined;
}

/**
 * The standard library, laid out as `stdlib/<name>.vs` and addressed as `std/<name>`.
 *
 * MODULES.md §2 puts `std/...` first in the resolution order, so a standard-library module is never
 * shadowed by a project file of the same name.
 */
export function createStandardLibraryFileSystem(
  rootDirectory: string = defaultStandardLibraryDirectory(),
): ModuleFileSystem {
  return {
    exists: (path): boolean => {
      const file = standardLibraryPath(path);
      return file !== undefined && existsSync(join(rootDirectory, file));
    },
    read: (path): string | undefined => {
      const file = standardLibraryPath(path);
      if (file === undefined) return undefined;
      const absolute = join(rootDirectory, file);
      return existsSync(absolute) ? readFileSync(absolute, 'utf8') : undefined;
    },
  };
}

/** The repository's `stdlib` directory, resolved from this package. */
export function defaultStandardLibraryDirectory(): string {
  return fileURLToPath(new URL('../../../stdlib/', import.meta.url));
}

/** 'std/math.vs' becomes 'math.vs'; anything else is not a standard-library path. */
function standardLibraryPath(path: string): string | undefined {
  if (!path.startsWith('std/') || !path.endsWith('.vs')) return undefined;
  const name = path.slice('std/'.length, -'.vs'.length);
  return name.length === 0 || name.includes('/') ? undefined : `${name}.vs`;
}

/**
 * A project file system with the standard library behind it. `std/...` is answered by the standard
 * library, everything else by the project.
 */
export function createCompositeFileSystem(
  project: ModuleFileSystem,
  standardLibrary: ModuleFileSystem,
): ModuleFileSystem {
  const isStandard = (path: string): boolean => standardLibraryPath(path) !== undefined;
  return {
    exists: (path): boolean =>
      isStandard(path) ? standardLibrary.exists(path) : project.exists(path),
    read: (path): string | undefined =>
      isStandard(path) ? standardLibrary.read(path) : project.read(path),
  };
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
