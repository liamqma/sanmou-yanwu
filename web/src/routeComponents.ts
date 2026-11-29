import { lazy, type ComponentType } from 'react';

export interface RouteComponents {
  Analytics: ComponentType;
  Contributors: ComponentType;
  NotFound: ComponentType;
}

export const clientRouteComponents: RouteComponents = {
  Analytics: lazy(() => import('./pages/Analytics')),
  Contributors: lazy(() => import('./pages/Contributors')),
  NotFound: lazy(() => import('./pages/NotFound')),
};
