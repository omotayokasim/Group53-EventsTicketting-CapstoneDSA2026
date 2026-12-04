import { DomainError } from '../domain/errors.js';

export class Router {
  #routes = [];

  add(method, path, handler) {
    if (typeof method !== 'string' || method.trim().length === 0) {
      throw new TypeError('A route requires an HTTP method.');
    }
    if (typeof path !== 'string' || !path.startsWith('/')) {
      throw new TypeError('A route requires an absolute path.');
    }
    if (typeof handler !== 'function') {
      throw new TypeError('A route handler must be a function.');
    }

    const normalizedMethod = method.toUpperCase();
    const segments = path.split('/').filter((segment) => segment.length > 0);
    for (const segment of segments) {
      if (segment.startsWith(':') && segment.length === 1) {
        throw new TypeError('A route parameter name is required.');
      }
      if (segment.includes(':') && !segment.startsWith(':')) {
        throw new TypeError('Route parameters must be complete path segments.');
      }
    }
    this.#routes.push({ method: normalizedMethod, path, segments, handler });
    return this;
  }

  get(path, handler) {
    return this.add('GET', path, handler);
  }

  post(path, handler) {
    return this.add('POST', path, handler);
  }

  put(path, handler) {
    return this.add('PUT', path, handler);
  }

  patch(path, handler) {
    return this.add('PATCH', path, handler);
  }

  delete(path, handler) {
    return this.add('DELETE', path, handler);
  }

  match(method, path) {
    const normalizedMethod = method.toUpperCase();
    const segments = path.split('/').filter((segment) => segment.length > 0);

    for (const route of this.#routes) {
      if (route.method !== normalizedMethod || route.segments.length !== segments.length) {
        continue;
      }

      const params = {};
      let matched = true;

      for (let index = 0; index < route.segments.length; index += 1) {
        const routeSegment = route.segments[index];
        const pathSegment = segments[index];

        if (routeSegment.startsWith(':')) {
          const name = routeSegment.slice(1);
          if (!name) {
            matched = false;
            break;
          }
          try {
            params[name] = decodeURIComponent(pathSegment);
          } catch {
            throw new DomainError('The request path is invalid.', 'BAD_PATH');
          }
        } else if (routeSegment !== pathSegment) {
          matched = false;
          break;
        }
      }

      if (matched) {
        return { handler: route.handler, params };
      }
    }

    return undefined;
  }
}
