import { lazy, type ComponentType } from 'react';

export interface RouteComponents {
  Analytics: ComponentType;
  Contributors: ComponentType;
  Simulator: ComponentType;
  NotFound: ComponentType;
}

export const clientRouteComponents: RouteComponents = {
  Analytics: lazy(() => import('./pages/Analytics')),
  Contributors: lazy(() => import('./pages/Contributors')),
  Simulator: lazy(() => import('./pages/Simulator')),
  NotFound: lazy(() => import('./pages/NotFound')),
};
